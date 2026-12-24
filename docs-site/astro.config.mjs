import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://docs.tabline.tech',
  integrations: [
    starlight({
      title: 'Tabline Docs',
      description:
        'Documentation for Tabline, a Claude Code session manager and board for Claude Code sessions.',
      logo: { src: './src/assets/mark.svg', alt: 'Tabline' },
      favicon: '/favicon.svg',
      head: [
        {
          tag: 'script',
          attrs: {
            type: 'module',
            src: 'https://static.cloudflareinsights.com/beacon.min.js',
            'data-cf-beacon': '{"token": "db7c84ae0e794e4f824a2269c65de752"}',
          },
        },
        {
          tag: 'script',
          content:
            "try{if(!localStorage.getItem('starlight-theme'))localStorage.setItem('starlight-theme','dark')}catch(e){}",
        },
      ],
      customCss: ['./src/styles/theme.css'],
      social: [
        { icon: 'github', label: 'GitHub', href: 'https://github.com/tabline-dev/tabline' },
        { icon: 'external', label: 'tabline.tech', href: 'https://tabline.tech' },
      ],
      sidebar: [
        {
          label: 'Getting started',
          items: [
            'getting-started/install',
            'getting-started/first-board',
            'getting-started/new-machine',
          ],
        },
        {
          label: 'The board',
          items: [
            'board/workbench',
            'board/plans-and-lists',
            'board/notes-and-files',
            'board/spaces',
            'board/profile',
          ],
        },
        {
          label: 'Sessions',
          items: ['sessions/tmux', 'sessions/usage-limits', 'sessions/telegram'],
        },
        {
          label: 'Remote access',
          items: ['remote/phone-and-relay', 'remote/deploying-a-relay'],
        },
        {
          label: 'Guides',
          items: ['guides/plan-vs-spec-file', 'guides/task-board-for-agents-in-tmux'],
        },
        { label: 'Self-hosting', items: ['self-hosting/cloud'] },
        { label: 'Reference', items: ['reference/tabline', 'reference/usage-statistics'] },
        'troubleshooting',
        'known-limitations',
      ],
    }),
  ],
});
