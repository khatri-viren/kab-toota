# Kab Toota

Use `docs/PLAN.md` for acceptance criteria and `README.md` for working commands. From the repository root use `npm ci`, then `npm run check`. Keep the root lockfile and the `@future-agi/omega-*` scope. Do not initialize another Omega project here.

- Viren: `agents/src/runtime`, `cli`, `fixer`, `integrations/tirion`, shared configuration and dependency coordination.
- Aditya: `investigator`, `bisector`, `execution`, `git`, `evaluation` and `cases/`.
- Prashant: `verifier`, `scribe`, `reporting`, `integrations/sonar`, `web/`, CI and SonarQube.
- For a contract change, coordinate with consumers and update types, fixtures and tests together. Tests belong with their module owner.

Keep automated tests offline. Never run target commands on the controller, put target data in credentials-bearing processes, or expose private state to the dashboard. Demo events are synthetic, never submission evidence. Keep this repository private until explicitly authorized to publish.
