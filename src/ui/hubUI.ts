import {
  APPAREL_ITEMS,
  CLUB_SETS,
  getClubSetBonuses,
  type ApparelCategory,
  type ClubSetDef,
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

/** Custom Brawl Stars–style gleaming golf club & bag SVG artwork colored to each exact set! */
function buildClubArtSVG(set: ClubSetDef): string {
  const { headColor, faceColor, shaftColor } = set.finish;
  const isMythic = set.tier === 'MYTHIC';
  const isLegend = set.tier === 'LEGEND';
  const id = `art_${set.id}`;

  const clover = isMythic
    ? `<g transform="translate(158 34)">
        <circle cx="0" cy="-10" r="8" fill="#32f06d" stroke="#083d19" stroke-width="2"/>
        <circle cx="-10" cy="0" r="8" fill="#32f06d" stroke="#083d19" stroke-width="2"/>
        <circle cx="10" cy="0" r="8" fill="#32f06d" stroke="#083d19" stroke-width="2"/>
        <circle cx="0" cy="10" r="8" fill="#24cc59" stroke="#083d19" stroke-width="2"/>
        <path d="M0 4 Q6 16 12 24" stroke="#188c3a" stroke-width="4" fill="none" stroke-linecap="round"/>
        <circle cx="0" cy="0" r="4" fill="#ffe161"/>
      </g>
      <text x="26" y="42" font-size="20" fill="#ffe161" font-weight="900">✦</text>
      <text x="48" y="24" font-size="12" fill="#ffffff" font-weight="900">✦</text>
      <text x="166" y="102" font-size="16" fill="#ffe161" font-weight="900">✦</text>`
    : isLegend
      ? `<text x="28" y="38" font-size="18" fill="#fff4b8" font-weight="900">✦</text>
         <text x="162" y="36" font-size="22" fill="#fff4b8" font-weight="900">✦</text>
         <text x="150" y="98" font-size="14" fill="#fff4b8" font-weight="900">✦</text>`
      : '';

  return `<svg class="bs-art-svg" viewBox="0 0 200 120" aria-hidden="true">
    <defs>
      <radialGradient id="${id}_glow" cx="50%" cy="55%" r="50%">
        <stop offset="0%" stop-color="${faceColor}" stop-opacity="${isMythic || isLegend ? '0.65' : '0.32'}"/>
        <stop offset="100%" stop-color="${headColor}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="${id}_head" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${faceColor}"/>
        <stop offset="48%" stop-color="${headColor}"/>
        <stop offset="100%" stop-color="#0d1117"/>
      </linearGradient>
    </defs>
    <ellipse cx="100" cy="64" rx="82" ry="48" fill="url(#${id}_glow)"/>
    <g transform="rotate(-14 100 66)">
      <!-- Rear Iron -->
      <line x1="68" y1="12" x2="108" y2="96" stroke="${shaftColor}" stroke-width="5" stroke-linecap="round"/>
      <rect x="61" y="6" width="8" height="22" rx="3" fill="#181c22"/>
      <polygon points="103,88 134,82 140,98 106,104" fill="${faceColor}" stroke="#000" stroke-width="2.5"/>
    </g>
    <g transform="rotate(8 100 66)">
      <!-- Hero Driver -->
      <line x1="78" y1="6" x2="96" y2="90" stroke="${shaftColor}" stroke-width="6.5" stroke-linecap="round"/>
      <line x1="76" y1="6" x2="94" y2="90" stroke="#ffffff" stroke-opacity="0.4" stroke-width="1.5"/>
      <rect x="73" y="2" width="10" height="24" rx="4" fill="#14171c" stroke="#000" stroke-width="2"/>
      <!-- Oversized gleaming driver head -->
      <path d="M88,80 C102,70 134,70 144,84 C150,94 140,108 118,110 C98,112 82,102 88,80 Z"
            fill="url(#${id}_head)" stroke="#000" stroke-width="3.5"/>
      <path d="M98,79 C110,74 128,74 136,83" fill="none" stroke="#ffffff" stroke-opacity="0.65" stroke-width="2.5" stroke-linecap="round"/>
      <rect x="86" y="79" width="10" height="14" rx="2" fill="${faceColor}" stroke="#000" stroke-width="2" transform="rotate(-12 91 86)"/>
    </g>
    ${clover}
  </svg>`;
}

export function createHubUI(
  container: HTMLElement,
  store: ProgressionStore,
  callbacks: HubUICallbacks,
): HubUIController {
  let visible = true;
  let activeTab: HubTab = 'play';
  let lockerCategory: ApparelCategory = 'shirt';
  let lbHoleCount: HoleCount = 9;
  let shopIndex = 0;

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
    <section class="hub-view hub-view-shop" data-ref="shopView" hidden></section>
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
    const isOverdrive = val > 10;
    const widthPct = Math.min(100, (val / 10) * 100);
    return `<div class="bs-stat-row ${isOverdrive ? 'is-overdrive' : ''}">
      <span class="bs-stat-lbl">${label}</span>
      <div class="bs-stat-bar">
        <div class="bs-stat-fill ${isOverdrive ? 'is-mythic' : ''}" style="width:${widthPct}%"></div>
      </div>
      <span class="bs-stat-val">${isOverdrive ? `${val}/10 ★` : `${val}/10`}</span>
    </div>`;
  }

  function visibleShopSets(): ClubSetDef[] {
    const owned = store.getState().ownedClubSets;
    return CLUB_SETS.filter((s) => !s.secret || owned.includes(s.id));
  }

  function renderShop(): void {
    const st = store.getState();
    const sets = visibleShopSets();
    if (shopIndex >= sets.length) shopIndex = Math.max(0, sets.length - 1);
    const eq = store.getEquippedClubSet();
    const bon = getClubSetBonuses(eq);
    const distBonusPct = Math.round((bon.distanceMult - 1) * 100);
    const spinBonusPct = Math.round((bon.spinMult - 1) * 100);

    const cards = sets.map((set, idx) => {
      const owned = st.ownedClubSets.includes(set.id);
      const equipped = st.equippedClubSet === set.id;
      const canAfford = st.coins >= set.price;
      const btnHtml = equipped
        ? `<button type="button" class="bs-act-btn is-equipped" disabled>✓ EQUIPPED</button>`
        : owned
          ? `<button type="button" class="bs-act-btn is-equip" data-club="${set.id}">EQUIP SET</button>`
          : `<button type="button" class="bs-act-btn is-buy" data-club="${set.id}" ${canAfford ? '' : 'disabled'}><i class="hub-coin-dot"></i> ${set.price.toLocaleString()}</button>`;

      const ribbonText =
        set.tier === 'ADMIN'
          ? '⚡ ADMIN 15/10'
          : set.tier === 'MYTHIC'
            ? '🍀 MYTHIC 12/10'
            : set.tier;

      return `<article class="bs-card ${equipped ? 'is-equipped' : ''}" data-tier="${set.tier}" data-sidx="${idx}">
        <div class="bs-ribbon" data-tier="${set.tier}">
          <span>${ribbonText}</span>
          <small>${esc(set.brand)}</small>
        </div>
        <div class="bs-art-stage">
          ${buildClubArtSVG(set)}
        </div>
        <div class="bs-card-body">
          <h3>${esc(set.name)}</h3>
          <p class="bs-desc">${esc(set.tagline)}</p>
          <div class="bs-stats">
            ${statRow('DIST', set.stats.distance)}
            ${statRow('SPIN', set.stats.spin)}
            ${statRow('FORG', set.stats.forgiveness)}
            ${statRow('CTRL', set.stats.control)}
          </div>
          ${btnHtml}
        </div>
      </article>`;
    }).join('');

    const dots = sets.map(
      (set, idx) =>
        `<button type="button" class="bs-dot ${idx === shopIndex ? 'is-active' : ''}" data-jump="${idx}" data-tier="${set.tier}" aria-label="Show ${esc(set.name)}"></button>`,
    ).join('');

    shopView.innerHTML = `<div class="bs-shop-shell">
      <div class="bs-shop-head">
        <div>
          <h2>CLUB MARKETPLACE</h2>
          <span class="hub-head-sub">SWIPE TO BROWSE ${sets.length} SETS · BAG: ${esc(eq.name.toUpperCase())} (+${distBonusPct}% DIST · +${spinBonusPct}% SPIN)</span>
        </div>
        <div class="bs-nav-btns">
          <button type="button" class="bs-arrow" data-scroll="-1" aria-label="Previous club set">◀</button>
          <button type="button" class="bs-arrow" data-scroll="1" aria-label="Next club set">▶</button>
        </div>
      </div>

      <div class="bs-carousel-wrap">
        <div class="bs-track" data-ref="bsTrack">${cards}</div>
      </div>

      <div class="bs-footer">
        <div class="bs-dots" data-ref="bsDots">${dots}</div>
        <form class="bs-secret-box" data-ref="secretForm" autocomplete="off">
          <input class="bs-secret-input" data-ref="secretInput" type="text" maxlength="16" placeholder="···" aria-label="Secret code" spellcheck="false" />
          <button type="submit" class="bs-secret-go" aria-label="Submit code">↵</button>
        </form>
      </div>
    </div>`;

    const secretForm = shopView.querySelector<HTMLFormElement>('[data-ref="secretForm"]');
    const secretInput = shopView.querySelector<HTMLInputElement>('[data-ref="secretInput"]');
    if (secretForm && secretInput) {
      secretForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const val = secretInput.value;
        if (!val.trim()) return;
        const res = store.redeemCode(val);
        secretInput.value = '';
        callbacks.onNotify(res.message, res.ok ? 'good' : 'hazard');
        if (res.ok && res.unlockedSetId) {
          const updatedSets = visibleShopSets();
          const newIdx = updatedSets.findIndex((s) => s.id === res.unlockedSetId);
          if (newIdx >= 0) {
            shopIndex = newIdx;
            renderShop();
            scrollToCard(newIdx);
          }
        }
      });
    }

    const track = shopView.querySelector<HTMLElement>('[data-ref="bsTrack"]');
    if (track) {
      // Restore scroll position & enable smooth wheel + drag-to-scroll on desktop
      if (shopIndex > 0) {
        const targetCard = track.querySelector<HTMLElement>(`[data-sidx="${shopIndex}"]`);
        if (targetCard) track.scrollLeft = targetCard.offsetLeft - Math.max(0, (track.clientWidth - targetCard.offsetWidth) / 2);
      }

      let isDragging = false;
      let startX = 0;
      let startScroll = 0;
      track.addEventListener('pointerdown', (e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        isDragging = true;
        startX = e.clientX;
        startScroll = track.scrollLeft;
      });
      track.addEventListener('pointermove', (e) => {
        if (!isDragging) return;
        track.scrollLeft = startScroll - (e.clientX - startX);
      });
      const stopDrag = () => {
        isDragging = false;
      };
      track.addEventListener('pointerup', stopDrag);
      track.addEventListener('pointercancel', stopDrag);
      track.addEventListener('pointerleave', stopDrag);
      track.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          track.scrollLeft += e.deltaY;
        }
      }, { passive: false });

      track.addEventListener('scroll', () => {
        const center = track.scrollLeft + track.clientWidth / 2;
        let bestIdx = 0;
        let bestDist = Infinity;
        track.querySelectorAll<HTMLElement>('.bs-card').forEach((c, i) => {
          const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - center);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        });
        if (bestIdx !== shopIndex) {
          shopIndex = bestIdx;
          shopView.querySelectorAll<HTMLElement>('.bs-dot').forEach((d, i) => {
            d.classList.toggle('is-active', i === bestIdx);
          });
        }
      }, { passive: true });
    }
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

  function scrollToCard(idx: number): void {
    const sets = visibleShopSets();
    const clamped = Math.max(0, Math.min(sets.length - 1, idx));
    shopIndex = clamped;
    const secretForm = shopView.querySelector<HTMLFormElement>('[data-ref="secretForm"]');
    const secretInput = shopView.querySelector<HTMLInputElement>('[data-ref="secretInput"]');
    if (secretForm && secretInput) {
      secretForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const val = secretInput.value;
        if (!val.trim()) return;
        const res = store.redeemCode(val);
        secretInput.value = '';
        callbacks.onNotify(res.message, res.ok ? 'good' : 'hazard');
        if (res.ok && res.unlockedSetId) {
          const updatedSets = visibleShopSets();
          const newIdx = updatedSets.findIndex((s) => s.id === res.unlockedSetId);
          if (newIdx >= 0) {
            shopIndex = newIdx;
            renderShop();
            scrollToCard(newIdx);
          }
        }
      });
    }

    const track = shopView.querySelector<HTMLElement>('[data-ref="bsTrack"]');
    const card = track?.querySelector<HTMLElement>(`[data-sidx="${clamped}"]`);
    if (track && card) {
      const target = card.offsetLeft - Math.max(0, (track.clientWidth - card.offsetWidth) / 2);
      track.scrollTo({ left: target, behavior: 'smooth' });
    }
    shopView.querySelectorAll<HTMLElement>('.bs-dot').forEach((d, i) => {
      d.classList.toggle('is-active', i === clamped);
    });
  }

  function onClick(e: MouseEvent): void {
    const el = (e.target as HTMLElement).closest<HTMLElement>(
      '[data-tab],[data-club],[data-apparel],[data-lcat],[data-lbh],[data-scroll],[data-jump]',
    );
    if (!el) return;

    if (el.dataset.tab) {
      activeTab = el.dataset.tab as HubTab;
      render();
      callbacks.onTabChange(activeTab);
      return;
    }

    if (el.dataset.scroll) {
      scrollToCard(shopIndex + Number(el.dataset.scroll));
      return;
    }

    if (el.dataset.jump !== undefined) {
      scrollToCard(Number(el.dataset.jump));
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
