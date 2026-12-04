// App version shown in the UI. Read from app.json (expo.version), which is kept in
// sync with package.json and the backend (see CLAUDE.md, rule 2), so the screens
// never show a stale, hard-coded version.
import appConfig from '../../app.json';

export const APP_VERSION: string = appConfig.expo.version;
