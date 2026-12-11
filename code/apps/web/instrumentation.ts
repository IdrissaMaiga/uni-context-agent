// Start-up checks of the web application (architecture.md, Section 9): Next.js calls register()
// once when the server starts. A configuration value that would silently switch a feature off,
// such as a mistyped NEPTUN_MODE, stops the start-up here with a message that names it. The
// evidence thresholds are checked as well, but an uncalibrated threshold is a warning, logged here
// and repeated by GET /api/health, not a crash (audit round 2, item 24): the chat and the public
// API refuse to answer on their own, and the admin pages must stay up to fix it.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { loadNeptunMode, readProjectEnv } = await import('@rag/shared');
  loadNeptunMode(readProjectEnv());
  void (async () => {
    const { log } = await import('./lib/log.ts');
    try {
      const [{ db }, { thresholdWarnings }] = await Promise.all([import('./lib/db.ts'), import('./lib/health-probes.ts')]);
      for (const warning of await thresholdWarnings(db())) log.warn('startup_warning', { warning });
    } catch (error) {
      log.warn('startup_check_failed', { check: 'thresholds', error });
    }
  })();
}
