import { roleCounts, ROLES, ROLE_IDS, settlementsByRole, type Role } from '../gen/realm-info';
import type { Settlement } from '../gen/political';
import type { World } from '../gen/world';
import { placeName, realmName } from '../i18n/mapnames';
import { tr } from '../i18n';

const KIND_LABEL: Record<Settlement['kind'], string> = { capital: 'Capital', town: 'Town', village: 'Village', fort: 'Fort' };

/** The chips above the Realms list: "All" and one per role somebody has, with how many. */
export function renderRoleFilter(box: HTMLElement, world: World, selected: Role | null, onPick: (role: Role | null) => void): void {
  box.replaceChildren();
  const counts = roleCounts(world);
  const chip = (role: Role | null, label: string, n: number) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.setAttribute('aria-pressed', String(selected === role));
    b.append(label, ...(role ? [Object.assign(document.createElement('small'), { textContent: String(n), translate: false })] : []));
    b.addEventListener('click', () => onPick(role));
    box.append(b);
  };
  chip(null, 'All', 0);
  for (const role of ROLE_IDS) if (counts.has(role)) chip(role, ROLES[role], counts.get(role)!);
}

/**
 * The places that have `role`, under a header for each realm: the name in the map language, the level
 * (capital, town…) and the population. Each row is one grid of three columns (name, level, people).
 */
export function renderRolePlaces(
  list: HTMLElement,
  world: World,
  role: Role,
  realmOrder: readonly number[],
  palette: readonly string[],
  onOpen: (s: Settlement) => void,
): void {
  for (const g of settlementsByRole(world, role, realmOrder)) {
    const k = world.political.kingdoms[g.kingdom];
    const head = document.createElement('li');
    head.className = 'role-group';
    const sw = document.createElement('span');
    sw.className = 'swatch';
    if (k) sw.style.background = palette[k.color % palette.length];
    const hn = document.createElement('span');
    hn.className = 'kname';
    hn.translate = false;
    hn.textContent = k ? realmName(k) : tr('Unclaimed land');
    head.append(sw, hn);
    list.append(head);
    for (const s of g.settlements) {
      const li = document.createElement('li');
      li.className = 'role-place';
      const nm = document.createElement('span');
      nm.className = 'kname';
      nm.translate = false;
      nm.textContent = placeName(s);
      nm.title = nm.textContent;
      const kind = document.createElement('span');
      kind.className = 'kmeta kind';
      kind.textContent = KIND_LABEL[s.kind];
      const pop = document.createElement('span');
      pop.className = 'kmeta pop';
      pop.translate = false;
      pop.textContent = s.population.toLocaleString('en');
      li.append(nm, kind, pop);
      li.tabIndex = 0;
      li.addEventListener('click', () => onOpen(s));
      li.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') onOpen(s);
      });
      list.append(li);
    }
  }
}
