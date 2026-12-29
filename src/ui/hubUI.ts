import {
  APPAREL_ITEMS,
  CLUB_SETS,
  getClubSetBonuses,
  type ApparelCategory,
  type ProgressionStore,
} from '../game/progression';
import { formatToPar, type HoleCount } from './golfUI';

export type HubTab = 'play' | 'shop' | 'locker' | 'leaderboard';

export interface HubUICallbacks {
  onTabChange(tab: HubTab): void;
  onNotify(text: string, variant?: 'info' | 'good' | 'hazard'): void;
}

export interface HubUIController {
  setVisible(visible: boolean): void;
  setTab(tab: HubTab): void;
  getTab(): HubTab;
  refresh(): void;
  destroy(): void;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (t: string) => String(t).replace(/[&<>"']/g, (c) => ESC[c]);

export function createHubUI(
  container: HTMLElement,
  store: ProgressionStore,
  callbacks: HubUICallbacks,
): HubUIController {
  let visible = true;
  let activeTab: HubTab = 'play';
  let lockerCategory: ApparelCategory = 'shirt';
  let lbHoleCount: HoleCount = 9;

  const root = document.createElement('div');
  root.className = 'hub-root';
  root.innerHTML = `
    <header class="hub-bar" data-ref="bar">
      <nav class="hub-tabs" role="tablist" aria-label="Career hub">
        <button type="button" class="hub-tab" role="tab" data-tab="play" aria-selected="true">TEE OFF</button>
        <button type="button" class="hub-tab" role="tab" data-tab="shop" aria-selected="false">PRO SHOP</button>
        <button type="button" class="hub-tab" role="tab" data-tab="locker" aria-selected="false">LOCKER ROOM</button>
        <button type="button" class="hub-tab" role="tab" data-tab="leaderboard" aria-selected="false">LEADERBOARD</button>
      </nav>
      <div class="hub-coins" title="Earn coins by scoring pars, birdies, eagles & completing rounds!">
        <i class="hub-coin-dot"></i><span data-ref="coins">0</span>
      </div>
    </header>
    <section class="hub-view" data-ref="shopView" hidden></section>
    <section class="hub-view hub-view-locker" data-ref="lockerView" hidden>
      <div class="hub-locker-badge" data-ref="lockerBadge">LIVE 3D PREVIEW</div>
      <div class="hub-locker-drawer" data-ref="lockerDrawer"></div>
    </section>
    <section class="hub-view" data-ref="lbView" hidden></section>
  `;
  container.appendChild(root);

  const bar = root.querySelector<HTMLElement>('[data-ref="bar"]')!;
  const coinsEl = root.querySelector<HTMLElement>('[data-ref="coins"]')!;
  const shopView = root.querySelector<HTMLElement>('[data-ref="shopView"]')!;
  const lockerView = root.querySelector<HTMLElement>('[data-ref="lockerView"]')!;
  const lockerDrawer = root.querySelector<HTMLElement>('[data-ref="lockerDrawer"]')!;
  const lockerBadge = root.querySelector<HTMLElement>('[data-ref="lockerBadge"]')!;
  const lbView = root.querySelector<HTMLElement>('[data-ref="lbView"]')!;
  const tabBtns = Array.from(root.querySelectorAll<HTMLElement>('[data-tab]'));

  function statRow(label: string, val: number): string {
    return `<div class="hub-stat-row">
      <span class="hub-stat-lbl">${label}</span>
      <div class="hub-stat-bar"><div class="hub-stat-fill" style="width:${val * 10}%"></div></div>
      <span class="hub-stat-val">${val}/10</span>
    </div>`;
  }

  function renderShop(): void {
    const st = store.getState();
    const eq = store.getEquippedClubSet();
    const bon = getClubSetBonuses(eq);
    const distBonusPct = Math.round((bon.distanceMult - 1) * 100);
    const spinBonusPct = Math.round((bon.spinMult - 1) * 100);

    const cards = CLUB_SETS.map((set) => {
      const owned = st.ownedClubSets.includes(set.id);
      const equipped = st.equippedClubSet === set.id;
      const canAfford = st.coins >= set.price;
      const btnHtml = equipped
        ? `<button type="button" class="hub-act-btn hub-act-equipped" disabled>EQUIPPED</button>`
        : owned
          ? `<button type="button" class="hub-act-btn hub-act-equip" data-club="${set.id}">EQUIP SET</button>`
          : `<button type="button" class="hub-act-btn hub-act-buy" data-club="${set.id}" ${canAfford ? '' : 'disabled'}>BUY · ${set.price.toLocaleString()} COINS</button>`;

      return `<article class="hub-card ${equipped ? 'is-equipped' : ''}">
        <div class="hub-card-top">
          <span class="hub-brand">${esc(set.brand)}</span>
          <span class="hub-tier" data-tier="${set.tier}">${set.tier}</span>
        </div>
        <div class="hub-card-title">
          <span class="hub-swatch" style="background:linear-gradient(135deg,${set.finish.faceColor},${set.finish.headColor} 65%,${set.finish.shaftColor})"></span>
          <h3>${esc(set.name)}</h3>
        </div>
        <p class="hub-desc">${esc(set.tagline)}</p>
        <div class="hub-stats">
          ${statRow('DIST', set.stats.distance)}
          ${statRow('SPIN', set.stats.spin)}
          ${statRow('FORG', set.stats.forgiveness)}
          ${statRow('CTRL', set.stats.control)}
        </div>
        ${btnHtml}
      </article>`;
    }).join('');

    shopView.innerHTML = `<div class="hub-inner">
      <div class="hub-head">
        <h2>PRO SHOP · CLUB SETS (${CLUB_SETS.length})</h2>
        <span class="hub-head-sub">BAG: ${esc(eq.name.toUpperCase())} (+${distBonusPct}% DIST · +${spinBonusPct}% SPIN)</span>
      </div>
      <div class="hub-grid">${cards}</div>
    </div>`;
  }

  function renderLocker(): void {
    const st = store.getState();
    const app = store.getEquippedAppearance();
    lockerBadge.textContent = `${app.shirt.brand} · ${app.pants.brand} · ${app.shoes.brand}`;

    const cats: Array<[ApparelCategory, string]> = [
      ['shirt', 'SHIRTS'],
      ['pants', 'PANTS'],
      ['shoes', 'SHOES'],
      ['headwear', 'HEADWEAR'],
      ['ball', 'BALLS'],
    ];

    const pills = cats
      .map(
        ([k, lbl]) =>
          `<button type="button" class="hub-pill" data-lcat="${k}" aria-pressed="${k === lockerCategory}">${lbl}</button>`,
      )
      .join('');

    const items = APPAREL_ITEMS.filter((a) => a.category === lockerCategory);
    const cards = items
      .map((item) => {
        const owned = st.ownedApparel.includes(item.id);
        const equipped = st.equippedApparel[item.category] === item.id;
        const canAfford = st.coins >= item.price;
        const btnHtml = equipped
          ? `<button type="button" class="hub-act-btn hub-act-equipped" disabled>EQUIPPED</button>`
          : owned
            ? `<button type="button" class="hub-act-btn hub-act-equip" data-apparel="${item.id}">EQUIP</button>`
            : `<button type="button" class="hub-act-btn hub-act-buy" data-apparel="${item.id}" ${canAfford ? '' : 'disabled'}>BUY · ${item.price.toLocaleString()} COINS</button>`;

        return `<article class="hub-card ${equipped ? 'is-equipped' : ''}">
          <div class="hub-card-top">
            <span class="hub-brand">${esc(item.brand)}</span>
            ${item.price === 0 ? '<span class="hub-tier">STARTER</span>' : ''}
          </div>
          <div class="hub-card-title">
            <span class="hub-swatch" style="background:${item.color}"></span>
            <h3>${esc(item.name)}</h3>
          </div>
          <p class="hub-desc">${esc(item.tagline)}</p>
          ${btnHtml}
        </article>`;
      })
      .join('');

    lockerDrawer.innerHTML = `
      <div class="hub-head">
        <h2>LOCKER ROOM</h2>
        <span class="hub-head-sub">TAP TO EQUIP LIVE ON YOUR 3D GOLFER</span>
      </div>
      <div class="hub-pills">${pills}</div>
      <div class="hub-apparel-grid">${cards}</div>
    `;
  }

  function renderLeaderboard(): void {
    const st = store.getState();
    const s = st.stats;
    const rows = store.getLeaderboard(lbHoleCount);

    const pills = ([3, 9, 18] as HoleCount[])
      .map(
        (n) =>
          `<button type="button" class="hub-pill" data-lbh="${n}" aria-pressed="${n === lbHoleCount}">${n} HOLES</button>`,
      )
      .join('');

    const tableRows = rows
      .map((entry, idx) => {
        const pos = rows.findIndex((x) => x.toPar === entry.toPar) + 1;
        const tied = rows.filter((x) => x.toPar === entry.toPar).length > 1;
        const sign = entry.toPar < 0 ? 'under' : entry.toPar > 0 ? 'over' : 'even';
        return `<tr class="${entry.isUser ? 'is-user' : ''}">
          <td class="hub-lb-pos">${tied ? 'T' : ''}${pos}${idx === 0 ? ' ★' : ''}</td>
          <td>${esc(entry.playerName)}${entry.isUser ? '<span class="hub-you-tag">YOU</span>' : ''}</td>
          <td>${esc(entry.clubSetName)}</td>
          <td class="hub-lb-score">${entry.strokes}</td>
          <td><div class="hub-lb-par" data-sign="${sign}">${formatToPar(entry.toPar)}</div></td>
          <td>${esc(entry.date)}</td>
        </tr>`;
      })
      .join('');

    lbView.innerHTML = `<div class="hub-inner">
      <div class="hub-head">
        <h2>TOUR LEADERBOARD &amp; CAREER</h2>
        <div class="hub-pills">${pills}</div>
      </div>
      <div class="hub-career-strip">
        <div class="hub-kpi"><small>ROUNDS</small><b>${s.roundsPlayed}</b></div>
        <div class="hub-kpi"><small>BIRDIES</small><b>${s.birdies}</b></div>
        <div class="hub-kpi"><small>EAGLES</small><b>${s.eagles}</b></div>
        <div class="hub-kpi"><small>HOLES IN ONE</small><b>${s.holesInOne}</b></div>
        <div class="hub-kpi"><small>LONGEST DRIVE</small><b>${s.longestDrive > 0 ? `${s.longestDrive} YD` : '—'}</b></div>
        <div class="hub-kpi"><small>TOTAL COINS</small><b>${s.totalCoinsEarned.toLocaleString()}</b></div>
      </div>
      <table class="hub-lb-table">
        <thead>
          <tr><th>POS</th><th>GOLFER</th><th>CLUB SET</th><th>SCORE</th><th>+/−</th><th>DATE</th></tr>
        </thead>
        <tbody>${tableRows}</tbody>
      </table>
    </div>`;
  }

  function render(): void {
    root.hidden = !visible;
    bar.hidden = !visible;
    container.classList.toggle('is-hub-overlay', visible && activeTab !== 'play');
    if (!visible) return;

    coinsEl.textContent = store.getState().coins.toLocaleString();
    tabBtns.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === activeTab)));

    shopView.hidden = activeTab !== 'shop';
    lockerView.hidden = activeTab !== 'locker';
    lbView.hidden = activeTab !== 'leaderboard';

    if (activeTab === 'shop') renderShop();
    else if (activeTab === 'locker') renderLocker();
    else if (activeTab === 'leaderboard') renderLeaderboard();
  }

  function onClick(e: MouseEvent): void {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tab],[data-club],[data-apparel],[data-lcat],[data-lbh]');
    if (!el) return;

    if (el.dataset.tab) {
      activeTab = el.dataset.tab as HubTab;
      render();
      callbacks.onTabChange(activeTab);
      return;
    }

    if (el.dataset.club) {
      const res = store.buyOrEquipClubSet(el.dataset.club);
      if (res.message) callbacks.onNotify(res.message, res.ok ? 'good' : 'hazard');
      render();
      return;
    }

    if (el.dataset.apparel) {
      const res = store.buyOrEquipApparel(el.dataset.apparel);
      if (res.message) callbacks.onNotify(res.message, res.ok ? 'good' : 'hazard');
      render();
      return;
    }

    if (el.dataset.lcat) {
      lockerCategory = el.dataset.lcat as ApparelCategory;
      renderLocker();
      return;
    }

    if (el.dataset.lbh) {
      lbHoleCount = Number(el.dataset.lbh) as HoleCount;
      renderLeaderboard();
    }
  }

  root.addEventListener('click', onClick);
  const unsub = store.subscribe(() => render());
  render();

  return {
    setVisible(v: boolean) {
      visible = v;
      if (!v) activeTab = 'play';
      render();
    },
    setTab(t: HubTab) {
      activeTab = t;
      render();
      callbacks.onTabChange(t);
    },
    getTab() {
      return activeTab;
    },
    refresh() {
      render();
    },
    destroy() {
      unsub();
      root.removeEventListener('click', onClick);
      root.remove();
    },
  };
}
