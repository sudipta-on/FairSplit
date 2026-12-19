/**
 * The public pages anyone can open, for the sitemap page and the generated sitemap.xml.
 * Signed-in areas (/me, /moderator, /admin) and private bill links are left out on purpose.
 */
export interface PublicPage {
  path: string;
  title: string;
  description: string;
}

export const publicPages: readonly PublicPage[] = [
  { path: '/', title: 'Home', description: 'How FairSplit splits a bill, told as a story at a café.' },
  {
    path: '/demo',
    title: 'Sample group',
    description: 'A working group with made-up data you can click through. Nothing is saved.',
  },
  {
    path: '/privacy',
    title: 'Privacy policy',
    description: 'What FairSplit stores, who can see it, and how to have it removed.',
  },
  {
    path: '/terms',
    title: 'Terms and conditions',
    description: 'The rules for using FairSplit and what it is (and isn’t) responsible for.',
  },
  { path: '/sitemap', title: 'Sitemap', description: 'Every public page on this site.' },
];
