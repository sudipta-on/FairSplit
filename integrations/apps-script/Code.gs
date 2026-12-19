/**
 * FairSplit email relay (docs/ARCHITECTURE.md §9.1).
 *
 * Deployed as a web app that runs as you, so mail goes out from your Gmail with the name
 * "FairSplit". The web app accepts anonymous POSTs, so every request must carry a valid
 * HMAC-SHA256 signature made with the secret in Script Properties (FAIRSPLIT_SECRET).
 *
 * Request body: { payload: string (JSON), ts: string (ms since epoch), sig: hex HMAC of `${ts}.${payload}` }
 * payload:      { id, to: 'owner' | email, subject, html, text, replyTo? }      (an email; the default)
 *               { kind: 'sheet_info' | 'sheet_check' | 'sheet_write' | 'sheet_read', ... }  (sheet backups)
 * 'owner' means your own address (the account this script runs as), so it never has to be stored
 * anywhere else.
 *
 * Sheet backups (version 4): moderators share a Google Sheet with this account, and FairSplit writes the
 * group's data into it. The script only ever writes into a sheet that is empty or already holds that
 * group's backup, and only reads FairSplit's own tabs. scheduledSync() runs every Sunday and Wednesday
 * (installTriggers sets that up) and asks Supabase to back up every linked group, which also keeps the
 * Supabase project active.
 */

var MAX_SKEW_MS = 5 * 60 * 1000;
var RELAY_VERSION = 4;
var ABOUT_TAB = 'About';

/**
 * The shared secret. FAIRSPLIT_SECRET is the documented name; APPS_SCRIPT_SECRET (the name used in
 * Supabase) is accepted too, and stray spaces or quotes from copy-paste are ignored.
 */
function getSecret() {
  var props = PropertiesService.getScriptProperties();
  var value = props.getProperty('FAIRSPLIT_SECRET') || props.getProperty('APPS_SCRIPT_SECRET') || '';
  return String(value)
    .trim()
    .replace(/^["']|["']$/g, '');
}

/**
 * Health check (GET on the /exec URL). Says which script project answered and whether it can see
 * the secret, never the secret itself, so the admin console can point at the exact problem.
 */
function doGet() {
  return reply({
    ok: true,
    service: 'fairsplit-relay',
    version: RELAY_VERSION,
    scriptId: ScriptApp.getScriptId(),
    secretSet: getSecret() !== '',
    propertyNames: PropertiesService.getScriptProperties().getKeys(),
  });
}

function doPost(e) {
  try {
    var secret = getSecret();
    if (!secret) return reply({ ok: false, error: 'not_configured', scriptId: ScriptApp.getScriptId() });

    var body = JSON.parse(e.postData.contents);
    var ts = Number(body.ts);
    if (!ts || Math.abs(Date.now() - ts) > MAX_SKEW_MS) return reply({ ok: false, error: 'stale' });

    // Hash as UTF-8 explicitly (the server also sends the payload as plain ASCII).
    var expected = toHex(
      Utilities.computeHmacSha256Signature(
        String(body.ts) + '.' + body.payload,
        secret,
        Utilities.Charset.UTF_8,
      ),
    );
    if (!safeEqual(expected, String(body.sig || ''))) return reply({ ok: false, error: 'bad_signature' });

    var message = JSON.parse(body.payload);
    if (message.kind && message.kind !== 'email') return reply(handleSheet(message));

    var cache = CacheService.getScriptCache();
    if (cache.get('sent:' + message.id)) return reply({ ok: true, duplicate: true });

    if (MailApp.getRemainingDailyQuota() < 1) return reply({ ok: false, error: 'quota_exhausted' });

    var to = message.to === 'owner' ? Session.getEffectiveUser().getEmail() : message.to;
    var options = { name: 'FairSplit', htmlBody: message.html };
    if (message.replyTo) options.replyTo = message.replyTo;
    MailApp.sendEmail(to, message.subject, message.text, options);

    cache.put('sent:' + message.id, '1', 21600);
    return reply({ ok: true, remainingQuota: MailApp.getRemainingDailyQuota() });
  } catch (error) {
    return reply({ ok: false, error: 'exception' });
  }
}

// ---------------------------------------------------------------------------------------------------
// Sheet backups

function handleSheet(message) {
  if (message.kind === 'sheet_info') {
    return { ok: true, email: Session.getEffectiveUser().getEmail(), version: RELAY_VERSION };
  }
  if (['sheet_check', 'sheet_write', 'sheet_read'].indexOf(message.kind) === -1) {
    return { ok: false, error: 'unknown_kind' };
  }
  if (!/^[A-Za-z0-9_-]{25,100}$/.test(String(message.sheetId || '')) || !message.groupId) {
    return { ok: false, error: 'bad_request' };
  }

  var ss;
  try {
    ss = SpreadsheetApp.openById(message.sheetId);
  } catch (error) {
    return { ok: false, error: 'no_access' };
  }
  var owner = backupGroupId(ss);
  var state =
    owner === message.groupId ? 'ours' : owner ? 'other_group' : isBlank(ss) ? 'blank' : 'not_empty';

  if (message.kind === 'sheet_check') {
    if (state === 'other_group' || state === 'not_empty') return { ok: false, error: state };
    return { ok: true, state: state, title: ss.getName() };
  }

  if (message.kind === 'sheet_write') {
    if (state === 'other_group' || state === 'not_empty') return { ok: false, error: state };
    var lock = LockService.getScriptLock();
    lock.waitLock(60000);
    try {
      writeTabs(ss, message.tabs || []);
    } finally {
      lock.releaseLock();
    }
    return { ok: true, title: ss.getName() };
  }

  // sheet_read: only FairSplit's own tabs, and only from this group's backup.
  if (state !== 'ours') return { ok: false, error: state === 'other_group' ? 'other_group' : 'not_backup' };
  var tabs = {};
  (message.tabNames || []).forEach(function (name) {
    var sheet = ss.getSheetByName(String(name));
    if (!sheet || sheet.getLastRow() === 0) return;
    tabs[name] = sheet
      .getRange(1, 1, sheet.getLastRow(), Math.max(1, sheet.getLastColumn()))
      .getDisplayValues()
      .map(function (row) {
        return row.map(unguard);
      });
  });
  return { ok: true, tabs: tabs };
}

/** The Group ID in the About tab, or '' when the sheet holds no FairSplit backup. */
function backupGroupId(ss) {
  var about = ss.getSheetByName(ABOUT_TAB);
  if (!about || about.getLastRow() === 0) return '';
  var rows = about.getRange(1, 1, about.getLastRow(), 2).getDisplayValues();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === 'Group ID') return String(rows[i][1]).trim();
  }
  return '';
}

/** True when every tab is empty, so writing into it can't overwrite anything. */
function isBlank(ss) {
  return ss.getSheets().every(function (sheet) {
    return sheet.getLastRow() === 0;
  });
}

/** Text that starts like a formula gets a leading apostrophe, so Sheets never runs it. */
function guard(value) {
  var text = value === null || value === undefined ? '' : String(value);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function unguard(text) {
  return /^'[=+\-@]/.test(text) ? text.slice(1) : text;
}

function writeTabs(ss, tabs) {
  tabs.forEach(function (tab, index) {
    var rows = tab.rows || [];
    var width = rows.reduce(function (max, row) {
      return Math.max(max, row.length);
    }, 1);
    var sheet = ss.getSheetByName(tab.name) || ss.insertSheet(tab.name, index);
    sheet.clear();
    if (rows.length === 0) return;
    var values = rows.map(function (row) {
      var out = [];
      for (var i = 0; i < width; i++) out.push(guard(row[i]));
      return out;
    });
    var range = sheet.getRange(1, 1, values.length, width);
    range.setNumberFormat('@');
    range.setValues(values);
    sheet.getRange(1, 1, 1, width).setFontWeight('bold').setBackground('#E8F0EC');
    sheet.setFrozenRows(1);
    sheet.autoResizeColumns(1, width);
  });
  // A new spreadsheet starts with an empty "Sheet1"; drop empty tabs that aren't FairSplit's.
  var names = tabs.map(function (tab) {
    return tab.name;
  });
  ss.getSheets().forEach(function (sheet) {
    if (names.indexOf(sheet.getName()) === -1 && sheet.getLastRow() === 0 && ss.getSheets().length > 1) {
      ss.deleteSheet(sheet);
    }
  });
}

// ---------------------------------------------------------------------------------------------------
// Scheduled backup (Sunday and Wednesday)

/**
 * Asks Supabase to back up every linked group. Run by the triggers installTriggers() creates; you can
 * also run it by hand from the editor. Needs the script property SUPABASE_SYNC_URL:
 * https://<project-ref>.supabase.co/functions/v1/sheet-sync
 */
function scheduledSync() {
  var secret = getSecret();
  var url = String(PropertiesService.getScriptProperties().getProperty('SUPABASE_SYNC_URL') || '').trim();
  if (!secret || !url) {
    Logger.log('Set FAIRSPLIT_SECRET and SUPABASE_SYNC_URL in Script properties first.');
    return;
  }
  var payload = JSON.stringify({ kind: 'scheduled', at: new Date().toISOString() });
  var ts = String(Date.now());
  var sig = toHex(Utilities.computeHmacSha256Signature(ts + '.' + payload, secret, Utilities.Charset.UTF_8));
  var response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ payload: payload, ts: ts, sig: sig }),
    muteHttpExceptions: true,
  });
  Logger.log('Supabase answered ' + response.getResponseCode() + ': ' + response.getContentText());
}

/** Run once from the editor: backs up every Sunday and Wednesday at about 3 am India time. */
function installTriggers() {
  removeTriggers();
  [ScriptApp.WeekDay.SUNDAY, ScriptApp.WeekDay.WEDNESDAY].forEach(function (day) {
    ScriptApp.newTrigger('scheduledSync')
      .timeBased()
      .onWeekDay(day)
      .atHour(3)
      .inTimezone('Asia/Kolkata')
      .create();
  });
  Logger.log('Automatic backups set for Sunday and Wednesday, about 3 am India time.');
}

function removeTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === 'scheduledSync') ScriptApp.deleteTrigger(trigger);
  });
}

function reply(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function toHex(bytes) {
  return bytes
    .map(function (b) {
      var v = (b + 256) % 256;
      return (v < 16 ? '0' : '') + v.toString(16);
    })
    .join('');
}

/** Constant-time comparison, so the signature can't be guessed byte by byte. */
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Run once from the editor to grant the mail permission and check your setup. */
function checkSetup() {
  var secret = getSecret();
  Logger.log(
    'Script ID: ' + ScriptApp.getScriptId() + ' (the admin console shows the ID of the script it reaches)',
  );
  Logger.log('Script properties found: ' + PropertiesService.getScriptProperties().getKeys().join(', '));
  Logger.log('Sending as: ' + Session.getEffectiveUser().getEmail());
  Logger.log('Emails left today: ' + MailApp.getRemainingDailyQuota());
  Logger.log('Sheet backups: moderators share their Google Sheet with the address above, as Editor.');
  Logger.log(
    'Sync URL set: ' + Boolean(PropertiesService.getScriptProperties().getProperty('SUPABASE_SYNC_URL')),
  );
  Logger.log(
    'Automatic backups: ' +
      ScriptApp.getProjectTriggers().filter(function (t) {
        return t.getHandlerFunction() === 'scheduledSync';
      }).length +
      ' trigger(s) (run installTriggers once to set Sunday and Wednesday)',
  );
  Logger.log('Secret set: ' + Boolean(secret) + (secret ? ' (' + secret.length + ' characters)' : ''));
  if (!secret) {
    Logger.log(
      'Fix: Project Settings (gear icon) → Script properties → Add script property. Property: FAIRSPLIT_SECRET, ' +
        'value: exactly the same as APPS_SCRIPT_SECRET in Supabase → Edge Functions → Secrets. Save, then run checkSetup again.',
    );
  }
}
