# FairSplit relay (Google Apps Script): email and sheet backups

Sends FairSplit's emails from your Gmail. Today it sends one kind: **new group requests**, delivered to
your own inbox, with Reply-To set to the person who asked.

## Set up (about 5 minutes)

1. Go to <https://script.google.com>, create a project called **FairSplit mail**, and paste in `Code.gs`.
2. **Project Settings → Script Properties → Add property:** `FAIRSPLIT_SECRET` = a long random string.
   Make one with `openssl rand -hex 32`. Keep it out of the repo.
3. Run `checkSetup` once from the editor and accept the permissions. The log shows the sending address and
   today's quota.
4. **Deploy → New deployment → Web app.** Execute as: **Me**. Who has access: **Anyone**.
   (Anyone is required for server-to-server calls. The HMAC signature is what keeps others out.)
   Copy the `/exec` URL.
5. Give the Edge Function the same values (Supabase dashboard → Edge Functions → Secrets, or the CLI):

   ```sh
   supabase secrets set --project-ref whklrgspjvskdxmzfono \
     APPS_SCRIPT_URL="https://script.google.com/macros/s/…/exec" \
     APPS_SCRIPT_SECRET="<the same secret>" \
     IP_HASH_SALT="$(openssl rand -hex 16)"
   ```

Until step 5 is done, requests are still saved (and listed on the admin page); their email waits in
`email_outbox` with status `queued`.

## Limits

A personal Gmail account can send to about 100 recipients a day; Google Workspace about 1,500.
When you change `Code.gs`, deploy a **new version** of the same deployment so the URL stays the same.

## Sheet backups (version 4)

Moderators can link a Google Sheet to their group (Group settings → Backup to Google Sheets). FairSplit
writes the group's members, expenses, who paid, shares, payments and closed months into it, and can
restore the group from it. The script reads and writes the sheets as **your** Google account, so no
Google keys are stored anywhere; moderators share their sheet with your address as **Editor**.

The script writes only into a sheet that is empty or already holds that group's backup, and reads only
FairSplit's own tabs, so a shared sheet with other data in it is never touched.

To turn it on after updating `Code.gs`:

1. **Deploy → Manage deployments → Edit → Version: New version → Deploy** (the `/exec` URL stays the same).
2. Run `checkSetup` once and accept the new permissions (Google Sheets, external requests, triggers).
3. **Project Settings → Script Properties → Add property:**
   `SUPABASE_SYNC_URL` = `https://whklrgspjvskdxmzfono.supabase.co/functions/v1/sheet-sync`
4. Run `installTriggers` once. It backs up every linked group each **Sunday and Wednesday at about 3 am
   India time**. Those calls also count as activity, so the free Supabase project is not paused for
   inactivity.
5. Optional: run `scheduledSync` by hand to try it now. The log shows Supabase's answer.

`removeTriggers` stops the automatic backups.
