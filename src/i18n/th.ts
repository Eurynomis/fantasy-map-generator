/** English → Thai dictionary (see glossary-th.md for the fixed terms). One file per area under ./th/. */
import { EXTRA } from './th/extra';
import { HELP } from './th/help';
import { INSPECTOR } from './th/inspector';
import { LIBRARY } from './th/library';
import { MAIN } from './th/main';
import { PANEL } from './th/panel';
import { PROJECT } from './th/project';
import { REALM } from './th/realm';
import { SEARCH } from './th/search';
import { STORAGE } from './th/storage';
import { TOOLS } from './th/tools';
import { TUNING } from './th/tuning';

export const TH: Record<string, string> = {
  ...PANEL,
  ...TOOLS,
  ...INSPECTOR,
  ...REALM,
  ...HELP,
  ...LIBRARY,
  ...SEARCH,
  ...TUNING,
  ...MAIN,
  ...PROJECT,
  ...STORAGE,
  ...EXTRA,
};
