import {
  ARCHETYPES,
  COUNTRIES,
  HAIR_COLORS,
  SKIN_TONES,
  getAttributeCoinCost,
  type AttributeKey,
  type BodyBuild,
  type CareerEventDef,
  type CareerFinishOutcome,
  type CareerStore,
  type CountryCode,
  type FacialHair,
  type GolferArchetype,
  type GolferHeight,
  type HairStyle,
  type Handedness,
} from '../game/career';
import { getCourseMeta } from '../game/courses';
import {
  APPAREL_ITEMS,
  CLUB_SETS,
  getClubSetBonuses,
  type ApparelCategory,
  type ClubSetDef,
  type ProgressionStore,
} from '../game/progression';
import { formatToPar, type HoleCount } from './golfUI';

export type HubTab = 'play' | 'career' | 'creator' | 'shop' | 'locker' | 'leaderboard';
type CareerSubTab = 'schedule' | 'train' | 'standings' | 'trophies';

export interface HubUICallbacks {
  onTabChange(tab: HubTab): void;
  onStartCareerEvent(event: CareerEventDef): void;
  onNotify(text: string, variant?: 'info' | 'good' | 'hazard'): void;
}

export interface HubUIController {
  setVisible(visible: boolean): void;
  setTab(tab: HubTab): void;
  getTab(): HubTab;
  showTournamentSummary(outcome: CareerFinishOutcome): void;
  refresh(): void;
  destroy(): void;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (t: string) => String(t).replace(/[&<>"']/g, (c) => ESC[c]);

function countryFlag(code: CountryCode): string {
  return COUNTRIES.find((c) => c.code === code)?.flag ?? '⛳';
}

function ordinal(n: number): string {
  const s = ['TH', 'ST', 'ND', 'RD'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function diffStars(d: number): string {
  return '★'.repeat(Math.max(1, Math.min(5, d))) + '☆'.repeat(Math.max(0, 5 - d));
}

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
      <line x1="68" y1="12" x2="108" y2="96" stroke="${shaftColor}" stroke-width="5" stroke-linecap="round"/>
      <rect x="61" y="6" width="8" height="22" rx="3" fill="#181c22"/>
      <polygon points="103,88 134,82 140,98 106,104" fill="${faceColor}" stroke="#000" stroke-width="2.5"/>
    </g>
    <g transform="rotate(8 100 66)">
      <line x1="78" y1="6" x2="96" y2="90" stroke="${shaftColor}" stroke-width="6.5" stroke-linecap="round"/>
      <line x1="76" y1="6" x2="94" y2="90" stroke="#ffffff" stroke-opacity="0.4" stroke-width="1.5"/>
      <rect x="73" y="2" width="10" height="24" rx="4" fill="#14171c" stroke="#000" stroke-width="2"/>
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
  career: CareerStore,
  callbacks: HubUICallbacks,
): HubUIController {
  let visible = true;
  let activeTab: HubTab = 'play';
  let careerSubTab: CareerSubTab = 'schedule';
  let lockerCategory: ApparelCategory = 'shirt';
  let lbHoleCount: HoleCount = 9;
  let shopIndex = 0;
  let resetArmed = false;
  let summaryOutcome: CareerFinishOutcome | null = null;

  const root = document.createElement('div');
  root.className = 'hub-root';
  root.innerHTML = `
    <header class="hub-bar" data-ref="bar">
      <nav class="hub-tabs" role="tablist" aria-label="Career hub">
        <button type="button" class="hub-tab" role="tab" data-tab="play" aria-selected="true">TEE OFF</button>
        <button type="button" class="hub-tab hub-tab-career" role="tab" data-tab="career" aria-selected="false">CAREER</button>
        <button type="button" class="hub-tab" role="tab" data-tab="creator" aria-selected="false">GOLFER</button>
        <button type="button" class="hub-tab" role="tab" data-tab="shop" aria-selected="false">PRO SHOP</button>
        <button type="button" class="hub-tab" role="tab" data-tab="locker" aria-selected="false">LOCKER</button>
        <button type="button" class="hub-tab" role="tab" data-tab="leaderboard" aria-selected="false">BOARD</button>
      </nav>
      <div class="hub-right-chips">
        <button type="button" class="hub-ovr-chip" data-tab="career" title="Your Golfer Overall Rating — tap to train!">
          <small>OVR</small><b data-ref="ovrChip">60</b>
        </button>
        <div class="hub-coins" title="Earn coins from tournaments, birdies & eagles!">
          <i class="hub-coin-dot"></i><span data-ref="coins">0</span>
        </div>
      </div>
    </header>
    <section class="hub-view" data-ref="careerView" hidden></section>
    <section class="hub-view hub-view-locker" data-ref="creatorView" hidden>
      <div class="hub-locker-badge" data-ref="creatorBadge">LIVE 3D GOLFER</div>
      <div class="hub-locker-drawer" data-ref="creatorDrawer"></div>
    </section>
    <section class="hub-view hub-view-shop" data-ref="shopView" hidden></section>
    <section class="hub-view hub-view-locker" data-ref="lockerView" hidden>
      <div class="hub-locker-badge" data-ref="lockerBadge">LIVE 3D PREVIEW</div>
      <div class="hub-locker-drawer" data-ref="lockerDrawer"></div>
    </section>
    <section class="hub-view" data-ref="lbView" hidden></section>
    <div class="hub-modal" data-ref="summaryModal" hidden></div>
  `;
  container.appendChild(root);

  const bar = root.querySelector<HTMLElement>('[data-ref="bar"]')!;
  const coinsEl = root.querySelector<HTMLElement>('[data-ref="coins"]')!;
  const ovrChipEl = root.querySelector<HTMLElement>('[data-ref="ovrChip"]')!;
  const careerView = root.querySelector<HTMLElement>('[data-ref="careerView"]')!;
  const creatorView = root.querySelector<HTMLElement>('[data-ref="creatorView"]')!;
  const creatorDrawer = root.querySelector<HTMLElement>('[data-ref="creatorDrawer"]')!;
  const creatorBadge = root.querySelector<HTMLElement>('[data-ref="creatorBadge"]')!;
  const shopView = root.querySelector<HTMLElement>('[data-ref="shopView"]')!;
  const lockerView = root.querySelector<HTMLElement>('[data-ref="lockerView"]')!;
  const lockerDrawer = root.querySelector<HTMLElement>('[data-ref="lockerDrawer"]')!;
  const lockerBadge = root.querySelector<HTMLElement>('[data-ref="lockerBadge"]')!;
  const lbView = root.querySelector<HTMLElement>('[data-ref="lbView"]')!;
  const summaryModal = root.querySelector<HTMLElement>('[data-ref="summaryModal"]')!;
  const tabBtns = Array.from(root.querySelectorAll<HTMLElement>('.hub-tabs [data-tab]'));

  /* ------------------------------------------------------------------ */
  /* 1. CAREER MODE HQ                                                  */
  /* ------------------------------------------------------------------ */

  function renderCareer(): void {
    const cs = career.getState();
    const ovr = career.getOverall();
    const rank = career.getUserRank();
    const sched = career.getSchedule();
    const readyToAdvance = career.isSeasonReadyToAdvance();
    const flag = countryFlag(cs.profile.country);
    const tierTitle = cs.tier === 'qschool' ? 'Q-SCHOOL CIRCUIT' : 'PRO TOUR CIRCUIT';
    const cardStatusHtml = cs.hasTourCard
      ? `<span class="car-badge is-card">★ TOUR CARD HOLDER (YR ${cs.tourCardYear ?? 1})</span>`
      : `<span class="car-badge is-qschool">Q-SCHOOL HOPEFUL</span>`;
    const mastersBadgeHtml =
      cs.mastersWins > 0
        ? `<span class="car-badge is-masters">🏆 ${cs.mastersWins}× MASTERS CHAMP</span>`
        : cs.mastersQualifiedThisYear
          ? `<span class="car-badge is-masters">✉ MASTERS INVITED</span>`
          : '';

    const roundPills = ([3, 9, 18] as HoleCount[])
      .map(
        (n) =>
          `<button type="button" class="car-mini-btn" data-car-holes="${n}" aria-pressed="${cs.roundLength === n}">${n}H</button>`,
      )
      .join('');

    const subTabs: Array<[CareerSubTab, string]> = [
      ['schedule', 'SCHEDULE'],
      ['train', `ATTRIBUTES${cs.skillPoints > 0 ? ` (${cs.skillPoints} SP)` : ''}`],
      ['standings', `STANDINGS (#${rank})`],
      ['trophies', `TROPHIES (${cs.trophies.length})`],
    ];
    const subPillsHtml = subTabs
      .map(
        ([k, lbl]) =>
          `<button type="button" class="hub-pill" data-csub="${k}" aria-pressed="${k === careerSubTab}">${lbl}</button>`,
      )
      .join('');

    const createCallout = !cs.profile.created
      ? `<div class="car-callout">
          <div>
            <b>NEW PRO CAREER · CREATE YOUR GOLFER</b>
            <p>Customize your golfer's name, face, hair, build &amp; archetype before teeing off at Q-School!</p>
          </div>
          <button type="button" class="hub-act-btn hub-act-buy car-callout-btn" data-tab="creator">CREATE GOLFER →</button>
        </div>`
      : '';

    let bodyHtml = '';

    if (careerSubTab === 'schedule') {
      const trackerText =
        cs.tier === 'qschool'
          ? cs.hasTourCard
            ? 'TOUR CARD CLINCHED! Finish the remaining Q-School events or advance to join the Pro Tour!'
            : `GOAL: Finish TOP 5 in Q-School Standings (currently #${rank}) OR win any event to earn your Pro Tour Card!`
          : `THE MASTERS STATUS: ${career.getMastersStatusLabel()}`;

      const eventCards = sched
        .map((ev, idx) => {
          const course = getCourseMeta(ev.courseId);
          const status = career.getEventStatus(ev);
          const pastRes = cs.seasonResults.find((r) => r.eventId === ev.id);

          let actionHtml = '';
          if (status === 'completed' && pastRes) {
            actionHtml = `<div class="car-ev-done">
              <span class="car-ev-pos">${pastRes.tied ? 'T' : ''}${ordinal(pastRes.position)}</span>
              <span class="car-ev-score">${formatToPar(pastRes.userToPar)}</span>
              <small>+${pastRes.pointsEarned} PTS · +${pastRes.coinsEarned} COINS</small>
            </div>`;
          } else if (status === 'available') {
            actionHtml = `<button type="button" class="hub-act-btn ${ev.isMajor ? 'car-masters-btn' : 'hub-act-buy'}" data-play-event="${ev.id}">
              ${ev.isMajor ? '★ PLAY THE MASTERS ★' : `TEE OFF (${cs.roundLength} HOLES)`}
            </button>`;
          } else if (status === 'locked_order') {
            actionHtml = `<button type="button" class="hub-act-btn hub-act-buy" disabled>QUALIFIED · FINISH REGULAR EVENTS FIRST</button>`;
          } else {
            actionHtml = `<button type="button" class="hub-act-btn hub-act-buy" disabled>LOCKED · TOP 8 OR TOUR WIN REQUIRED</button>`;
          }

          return `<article class="car-ev-card ${ev.isMajor ? 'is-major' : ''} ${status === 'completed' ? 'is-done' : ''}">
            <div class="car-ev-head">
              <span class="car-ev-num">${ev.isMajor ? 'MAJOR CHAMPIONSHIP' : `EVENT ${idx + 1} OF ${sched.length}`}</span>
              <span class="car-ev-purse"><i class="hub-coin-dot"></i> ${ev.purseCoins.toLocaleString()} PURSE</span>
            </div>
            <h3>${esc(ev.name)}</h3>
            <div class="car-ev-course">
              <b>${esc(course.name)}</b> · ${esc(course.location)} · <span class="car-stars">${diffStars(course.difficulty)}</span>
            </div>
            <p class="car-ev-tag">${esc(ev.tagline)}</p>
            <div class="car-ev-meta">${esc(ev.fieldLabel)}</div>
            ${actionHtml}
          </article>`;
        })
        .join('');

      const advanceBanner = readyToAdvance
        ? `<div class="car-advance-box ${cs.tier === 'qschool' && cs.hasTourCard ? 'is-promo' : ''}">
            <div>
              <h3>${
                cs.tier === 'qschool' && cs.hasTourCard
                  ? '🎉 PRO TOUR CARD EARNED!'
                  : cs.tier === 'qschool'
                    ? `YEAR ${cs.year} Q-SCHOOL COMPLETE`
                    : `YEAR ${cs.year} PRO TOUR SEASON COMPLETE`
              }</h3>
              <p>${
                cs.tier === 'qschool' && cs.hasTourCard
                  ? `You graduated Q-School! Advance to Year ${cs.year + 1} to play 5 Pro Tour events including a shot at The Masters!`
                  : cs.tier === 'qschool'
                    ? `Finished #${rank}. Train up your OVR and run Q-School back in Year ${cs.year + 1}!`
                    : `Finished #${rank} on Tour. Start Year ${cs.year + 1} for fresh courses, purses & another Masters run!`
              }</p>
            </div>
            <button type="button" class="hub-act-btn hub-act-buy car-adv-btn" data-act="advance-season">
              ${cs.tier === 'qschool' && cs.hasTourCard ? `JOIN PRO TOUR · YEAR ${cs.year + 1} →` : `START YEAR ${cs.year + 1} →`}
            </button>
          </div>`
        : '';

      bodyHtml = `
        <div class="car-goal-strip ${cs.mastersQualifiedThisYear || (cs.tier === 'qschool' && cs.hasTourCard) ? 'is-good' : ''}">
          ${esc(trackerText)}
        </div>
        ${advanceBanner}
        <div class="car-ev-grid">${eventCards}</div>
      `;
    } else if (careerSubTab === 'train') {
      const attrs: Array<{ key: AttributeKey; label: string; desc: string }> = [
        { key: 'power', label: 'POWER', desc: 'Adds carry distance off the tee and fairways.' },
        { key: 'accuracy', label: 'ACCURACY', desc: 'Forgiveness against hook/slice misses on the meter.' },
        { key: 'control', label: 'CONTROL', desc: 'Calms swing meter tempo for crisper timing.' },
        { key: 'spin', label: 'SPIN', desc: 'Boosts wedge backspin bite & draw/fade workability.' },
        { key: 'putting', label: 'PUTTING', desc: 'Tightens putt start-line precision on fast greens.' },
      ];
      const coins = store.getState().coins;
      const rows = attrs
        .map((a) => {
          const val = cs.attributes[a.key];
          const maxed = val >= 99;
          const coinCost = getAttributeCoinCost(val);
          return `<div class="car-attr-card">
            <div class="car-attr-top">
              <div>
                <b>${a.label}</b>
                <small>${a.desc}</small>
              </div>
              <span class="car-attr-num">${val}</span>
            </div>
            <div class="car-attr-bar"><div class="car-attr-fill" style="width:${val}%"></div></div>
            <div class="car-attr-actions">
              <button type="button" class="hub-act-btn hub-act-buy" data-up-sp="${a.key}" ${maxed || cs.skillPoints < 1 ? 'disabled' : ''}>
                ${maxed ? 'MAXED' : '+2 · 1 SP'}
              </button>
              <button type="button" class="hub-act-btn hub-act-equip" data-up-coin="${a.key}" ${maxed || coins < coinCost ? 'disabled' : ''}>
                ${maxed ? '99 MAX' : `+1 · ${coinCost} COINS`}
              </button>
            </div>
          </div>`;
        })
        .join('');

      bodyHtml = `
        <div class="car-train-head">
          <div>
            <b>SKILL POINTS AVAILABLE: <span class="car-gold">${cs.skillPoints} SP</span></b>
            <small>Earn SP from tournament finishes &amp; under-par rounds, or train anytime with Coins!</small>
          </div>
          <div class="car-ovr-big"><small>OVERALL</small><b>${ovr}</b></div>
        </div>
        <div class="car-attr-grid">${rows}</div>
      `;
    } else if (careerSubTab === 'standings') {
      const standings = career.getSortedStandings();
      const cutAfter = cs.tier === 'qschool' ? 5 : 8;
      const cutText =
        cs.tier === 'qschool'
          ? '▲ TOP 5 EARN OFFICIAL PRO TOUR CARD ▲'
          : '▲ TOP 8 QUALIFY FOR THE MASTERS INVITATIONAL ▲';

      const trs = standings
        .map((row, idx) => {
          const pos = idx + 1;
          const cutRow =
            pos === cutAfter
              ? `<tr class="car-cutline"><td colspan="6">${cutText}</td></tr>`
              : '';
          return `<tr class="${row.isUser ? 'is-user' : ''}">
            <td class="hub-lb-pos">#${pos}</td>
            <td>${countryFlag(row.country)} ${esc(row.name)}${row.isUser ? '<span class="hub-you-tag">YOU</span>' : ''}</td>
            <td class="car-td-ovr">${row.ovr}</td>
            <td class="hub-lb-score">${row.wins}</td>
            <td class="hub-lb-score">${row.eventsPlayed}</td>
            <td class="hub-lb-score car-gold">${row.points.toLocaleString()}</td>
          </tr>${cutRow}`;
        })
        .join('');

      bodyHtml = `
        <table class="hub-lb-table">
          <thead>
            <tr><th>RK</th><th>GOLFER</th><th>OVR</th><th>WINS</th><th>EVTS</th><th>PTS</th></tr>
          </thead>
          <tbody>${trs}</tbody>
        </table>
      `;
    } else {
      const trophiesHtml =
        cs.trophies.length > 0
          ? `<div class="car-trophy-grid">${cs.trophies
              .map(
                (t) => `<article class="car-trophy ${t.isMajor ? 'is-major' : ''}">
                  <span class="car-trophy-icon">${t.isMajor ? '🧥🏆' : '🏆'}</span>
                  <div>
                    <b>${esc(t.eventName)}</b>
                    <small>${esc(t.courseName)} · YEAR ${t.year} · ${esc(t.scoreStr)}</small>
                  </div>
                </article>`,
              )
              .join('')}</div>`
          : `<p class="car-empty">No trophies yet — win a Q-School, Pro Tour, or Masters event to fill your cabinet!</p>`;

      const histHtml =
        cs.history.length > 0
          ? `<table class="hub-lb-table">
              <thead><tr><th>YEAR</th><th>CIRCUIT</th><th>RANK</th><th>WINS</th><th>PTS</th><th>SUMMARY</th></tr></thead>
              <tbody>${cs.history
                .map(
                  (h) => `<tr>
                    <td class="hub-lb-pos">YR ${h.year}</td>
                    <td>${h.tier === 'qschool' ? 'Q-SCHOOL' : 'PRO TOUR'}</td>
                    <td class="hub-lb-score">#${h.finalRank}</td>
                    <td class="hub-lb-score">${h.wins}</td>
                    <td class="hub-lb-score">${h.points.toLocaleString()}</td>
                    <td>${esc(h.note)}</td>
                  </tr>`,
                )
                .join('')}</tbody>
            </table>`
          : `<p class="car-empty">Complete Year 1 to record your season history.</p>`;

      bodyHtml = `
        <div class="car-sec-title">TROPHY CASE</div>
        ${trophiesHtml}
        <div class="car-sec-title">SEASON HISTORY</div>
        ${histHtml}
        <div class="car-reset-row">
          <button type="button" class="hub-act-btn car-reset-btn" data-act="reset-career">
            ${resetArmed ? 'TAP AGAIN TO RESET CAREER & GOLFER' : 'RESET CAREER PROGRESS'}
          </button>
        </div>
      `;
    }

    careerView.innerHTML = `<div class="hub-inner">
      <div class="car-hero">
        <div class="car-hero-left">
          <div class="car-ovr-badge"><small>OVR</small><b>${ovr}</b></div>
          <div class="car-id">
            <div class="car-badges">
              <span class="car-badge is-year">YEAR ${cs.year} · ${tierTitle}</span>
              ${cardStatusHtml}
              ${mastersBadgeHtml}
            </div>
            <h2>${flag} ${esc(cs.profile.name)}</h2>
            <div class="car-sub-stats">
              <span>RANK <b>#${rank}</b></span>
              <span>TOUR WINS <b>${cs.tourWins}</b></span>
              <span>SP <b>${cs.skillPoints}</b></span>
              <span>EARNINGS <b>${cs.careerEarnings.toLocaleString()}</b></span>
            </div>
          </div>
        </div>
        <div class="car-hero-right">
          <div class="car-round-len">
            <small>EVENT LENGTH</small>
            <div class="car-mini-seg">${roundPills}</div>
          </div>
          <button type="button" class="hub-act-btn hub-act-equip car-edit-btn" data-tab="creator">EDIT GOLFER</button>
        </div>
      </div>

      ${createCallout}

      <div class="hub-pills">${subPillsHtml}</div>

      ${bodyHtml}
    </div>`;
  }

  /* ------------------------------------------------------------------ */
  /* 2. FULL 3D CHARACTER CREATOR                                       */
  /* ------------------------------------------------------------------ */

  function renderCreator(): void {
    const cs = career.getState();
    const p = cs.profile;
    const ovr = career.getOverall();
    const flag = countryFlag(p.country);
    const archLocked = cs.profile.created || cs.seasonCompletedIds.length > 0 || cs.year > 1;

    creatorBadge.textContent = `${flag} ${p.name.toUpperCase()} · ${ovr} OVR · ${p.handedness === 'left' ? 'LEFTY' : 'RIGHTY'}`;

    const countryOpts = COUNTRIES.map(
      (c) => `<option value="${c.code}" ${c.code === p.country ? 'selected' : ''}>${c.flag} ${c.code} — ${c.label}</option>`,
    ).join('');

    const hairStyles: Array<[HairStyle, string]> = [
      ['curls', 'CURLS'],
      ['classic', 'CLASSIC'],
      ['buzz', 'BUZZ'],
      ['flow', 'FLOW'],
      ['spiky', 'SPIKY'],
      ['bald', 'BALD'],
    ];

    const facialStyles: Array<[FacialHair, string]> = [
      ['none', 'CLEAN'],
      ['stubble', 'STUBBLE'],
      ['goatee', 'GOATEE'],
      ['beard', 'BEARD'],
    ];

    const builds: Array<[BodyBuild, string]> = [
      ['slim', 'SLIM'],
      ['athletic', 'ATHLETIC'],
      ['power', 'POWER'],
    ];

    const heights: Array<[GolferHeight, string]> = [
      ['short', 'SHORT'],
      ['average', 'AVERAGE'],
      ['tall', 'TALL'],
    ];

    const archCards = (Object.keys(ARCHETYPES) as GolferArchetype[])
      .map((k) => {
        const a = ARCHETYPES[k];
        const sel = p.archetype === k;
        return `<button type="button" class="cc-arch ${sel ? 'is-sel' : ''}" data-cc-arch="${k}" ${archLocked && !sel ? 'disabled' : ''}>
          <b>${a.label}</b>
          <small>${a.tagline}</small>
        </button>`;
      })
      .join('');

    const activeEl = document.activeElement as HTMLInputElement | null;
    const preserveFocus = activeEl?.dataset?.ccName === '1';
    const selStart = preserveFocus ? activeEl.selectionStart : null;
    const selEnd = preserveFocus ? activeEl.selectionEnd : null;

    creatorDrawer.innerHTML = `
      <div class="hub-head">
        <h2>CHARACTER CREATOR</h2>
        <span class="car-ovr-inline">OVR ${ovr}</span>
      </div>

      <div class="cc-grid-2">
        <label class="cc-field">
          <span>GOLFER NAME</span>
          <input class="cc-input" data-cc-name="1" type="text" maxlength="16" value="${esc(p.name)}" placeholder="Your Pro Name" />
        </label>
        <label class="cc-field">
          <span>COUNTRY</span>
          <select class="cc-input" data-cc-country="1">${countryOpts}</select>
        </label>
      </div>

      <div class="cc-field">
        <span>SWING HANDEDNESS</span>
        <div class="hub-pills">
          <button type="button" class="hub-pill" data-cc-hand="right" aria-pressed="${p.handedness === 'right'}">RIGHT-HANDED</button>
          <button type="button" class="hub-pill" data-cc-hand="left" aria-pressed="${p.handedness === 'left'}">LEFT-HANDED</button>
        </div>
      </div>

      <div class="cc-field">
        <span>SKIN TONE</span>
        <div class="cc-swatches">
          ${SKIN_TONES.map(
            (st) =>
              `<button type="button" class="cc-sw" data-cc-skin="${st.hex}" style="--c:${st.hex}" title="${st.label}" aria-pressed="${p.skinTone.toLowerCase() === st.hex.toLowerCase()}"></button>`,
          ).join('')}
        </div>
      </div>

      <div class="cc-field">
        <span>HAIR STYLE</span>
        <div class="hub-pills">
          ${hairStyles.map(([k, lbl]) => `<button type="button" class="hub-pill" data-cc-hair="${k}" aria-pressed="${p.hairStyle === k}">${lbl}</button>`).join('')}
        </div>
      </div>

      <div class="cc-field">
        <span>HAIR &amp; BEARD COLOR</span>
        <div class="cc-swatches">
          ${HAIR_COLORS.map(
            (hc) =>
              `<button type="button" class="cc-sw" data-cc-hcolor="${hc.hex}" style="--c:${hc.hex}" title="${hc.label}" aria-pressed="${p.hairColor.toLowerCase() === hc.hex.toLowerCase()}"></button>`,
          ).join('')}
        </div>
      </div>

      <div class="cc-field">
        <span>FACIAL HAIR</span>
        <div class="hub-pills">
          ${facialStyles.map(([k, lbl]) => `<button type="button" class="hub-pill" data-cc-facial="${k}" aria-pressed="${p.facialHair === k}">${lbl}</button>`).join('')}
        </div>
      </div>

      <div class="cc-grid-2">
        <div class="cc-field">
          <span>BODY BUILD</span>
          <div class="hub-pills">
            ${builds.map(([k, lbl]) => `<button type="button" class="hub-pill" data-cc-build="${k}" aria-pressed="${p.build === k}">${lbl}</button>`).join('')}
          </div>
        </div>
        <div class="cc-field">
          <span>HEIGHT</span>
          <div class="hub-pills">
            ${heights.map(([k, lbl]) => `<button type="button" class="hub-pill" data-cc-height="${k}" aria-pressed="${p.height === k}">${lbl}</button>`).join('')}
          </div>
        </div>
      </div>

      <div class="cc-field">
        <span>STARTING ARCHETYPE ${archLocked ? '(LOCKED AFTER CAREER START)' : ''}</span>
        <div class="cc-arch-grid">${archCards}</div>
      </div>

      <div class="cc-attr-preview">
        <span>PWR <b>${cs.attributes.power}</b></span>
        <span>ACC <b>${cs.attributes.accuracy}</b></span>
        <span>CTL <b>${cs.attributes.control}</b></span>
        <span>SPN <b>${cs.attributes.spin}</b></span>
        <span>PUT <b>${cs.attributes.putting}</b></span>
      </div>

      <div class="cc-actions">
        <button type="button" class="hub-act-btn hub-act-equip" data-tab="locker">OUTFIT LOCKER</button>
        <button type="button" class="hub-act-btn hub-act-buy" data-act="save-pro">SAVE PRO &amp; PLAY CAREER →</button>
      </div>
    `;

    if (preserveFocus) {
      const inp = creatorDrawer.querySelector<HTMLInputElement>('[data-cc-name="1"]');
      if (inp) {
        inp.focus();
        if (selStart !== null && selEnd !== null) inp.setSelectionRange(selStart, selEnd);
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* 3. PRO SHOP, LOCKER ROOM, LEADERBOARD                              */
  /* ------------------------------------------------------------------ */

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
        const isMastersLocked = item.id === 'shirt_masters_jacket' && !owned;
        const canAfford = st.coins >= item.price;
        const btnHtml = equipped
          ? `<button type="button" class="hub-act-btn hub-act-equipped" disabled>EQUIPPED</button>`
          : owned
            ? `<button type="button" class="hub-act-btn hub-act-equip" data-apparel="${item.id}">EQUIP</button>`
            : isMastersLocked
              ? `<button type="button" class="hub-act-btn hub-act-buy" disabled>WIN THE MASTERS TO UNLOCK</button>`
              : `<button type="button" class="hub-act-btn hub-act-buy" data-apparel="${item.id}" ${canAfford ? '' : 'disabled'}>BUY · ${item.price.toLocaleString()} COINS</button>`;

        return `<article class="hub-card ${equipped ? 'is-equipped' : ''}">
          <div class="hub-card-top">
            <span class="hub-brand">${esc(item.brand)}</span>
            ${item.price === 0 ? '<span class="hub-tier">STARTER</span>' : isMastersLocked ? '<span class="hub-tier" data-tier="LEGEND">TROPHY</span>' : ''}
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

  /* ------------------------------------------------------------------ */
  /* 4. CAREER TOURNAMENT RECAP MODAL                                   */
  /* ------------------------------------------------------------------ */

  function renderSummaryModal(): void {
    if (!summaryOutcome) {
      summaryModal.hidden = true;
      return;
    }
    summaryModal.hidden = false;
    const o = summaryOutcome;
    const r = o.result;
    const course = getCourseMeta(r.courseId);
    const posStr = `${r.tied ? 'T' : ''}${ordinal(r.position)}`;

    const unlocks: string[] = [];
    if (o.wonMastersNow) {
      unlocks.push(`<div class="car-unlock is-masters">🧥🏆 MASTERS CHAMPION! THE GREEN JACKET HAS BEEN UNLOCKED &amp; EQUIPPED!</div>`);
    }
    if (o.earnedTourCardNow) {
      unlocks.push(`<div class="car-unlock is-card">★ PRO TOUR CARD EARNED! (+4 BONUS SP) — YOU'RE GOING ON TOUR!</div>`);
    }
    if (o.earnedMastersInviteNow) {
      unlocks.push(`<div class="car-unlock is-masters">✉ OFFICIAL INVITATION TO THE MASTERS AT MAGNOLIA NATIONAL EARNED!</div>`);
    }

    const lbRows = r.rows
      .map((row) => {
        const pos = r.rows.findIndex((x) => x.toPar === row.toPar) + 1;
        const tied = r.rows.filter((x) => x.toPar === row.toPar).length > 1;
        const sign = row.toPar < 0 ? 'under' : row.toPar > 0 ? 'over' : 'even';
        return `<tr class="${row.isUser ? 'is-user' : ''}">
          <td class="hub-lb-pos">${tied ? 'T' : ''}${pos}</td>
          <td>${countryFlag(row.country)} ${esc(row.name)}${row.isUser ? '<span class="hub-you-tag">YOU</span>' : ''}</td>
          <td class="car-td-ovr">${row.ovr}</td>
          <td class="hub-lb-score">${row.strokes}</td>
          <td><div class="hub-lb-par" data-sign="${sign}">${formatToPar(row.toPar)}</div></td>
          <td class="hub-lb-score car-gold">+${row.points}</td>
        </tr>`;
      })
      .join('');

    summaryModal.innerHTML = `<div class="hub-modal-sheet ${r.isMajor ? 'is-major' : ''}">
      <header class="hub-modal-head">
        <div>
          <small>${esc(r.eventName)} · ${esc(course.name)}</small>
          <h2>${r.position === 1 ? '🏆 CHAMPION · 1ST PLACE!' : `${posStr} PLACE · ${formatToPar(r.userToPar)}`}</h2>
        </div>
        <span class="car-ovr-inline">RK #${o.rankInStandings}</span>
      </header>

      ${unlocks.join('')}

      <div class="car-reward-strip">
        <div class="hub-kpi"><small>TOUR POINTS</small><b>+${r.pointsEarned}</b></div>
        <div class="hub-kpi"><small>PURSE COINS</small><b>+${r.coinsEarned.toLocaleString()}</b></div>
        <div class="hub-kpi"><small>SKILL POINTS</small><b>+${r.spEarned} SP</b></div>
        <div class="hub-kpi"><small>FINAL SCORE</small><b>${r.userStrokes} (${formatToPar(r.userToPar)})</b></div>
      </div>

      <div class="hub-modal-scroll">
        <table class="hub-lb-table">
          <thead><tr><th>POS</th><th>GOLFER</th><th>OVR</th><th>TOT</th><th>+/−</th><th>PTS</th></tr></thead>
          <tbody>${lbRows}</tbody>
        </table>
      </div>

      <div class="hub-modal-actions">
        <button type="button" class="hub-act-btn hub-act-equip" data-act="close-summary-train">SPEND SKILL POINTS</button>
        <button type="button" class="hub-act-btn hub-act-buy" data-act="close-summary">RETURN TO CAREER HQ →</button>
      </div>
    </div>`;
  }

  /* ------------------------------------------------------------------ */
  /* Master Render & Events                                             */
  /* ------------------------------------------------------------------ */

  function render(): void {
    const showAny = visible || summaryOutcome !== null;
    root.hidden = !showAny;
    bar.hidden = !visible;
    container.classList.toggle('is-hub-overlay', visible && activeTab !== 'play');
    renderSummaryModal();
    if (!visible) return;

    coinsEl.textContent = store.getState().coins.toLocaleString();
    ovrChipEl.textContent = String(career.getOverall());
    tabBtns.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === activeTab)));

    careerView.hidden = activeTab !== 'career';
    creatorView.hidden = activeTab !== 'creator';
    shopView.hidden = activeTab !== 'shop';
    lockerView.hidden = activeTab !== 'locker';
    lbView.hidden = activeTab !== 'leaderboard';

    if (activeTab === 'career') renderCareer();
    else if (activeTab === 'creator') renderCreator();
    else if (activeTab === 'shop') renderShop();
    else if (activeTab === 'locker') renderLocker();
    else if (activeTab === 'leaderboard') renderLeaderboard();
  }

  function scrollToCard(idx: number): void {
    const sets = visibleShopSets();
    const clamped = Math.max(0, Math.min(sets.length - 1, idx));
    shopIndex = clamped;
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
      '[data-tab],[data-csub],[data-car-holes],[data-play-event],[data-up-sp],[data-up-coin],[data-act],[data-cc-hand],[data-cc-skin],[data-cc-hair],[data-cc-hcolor],[data-cc-facial],[data-cc-build],[data-cc-height],[data-cc-arch],[data-club],[data-apparel],[data-lcat],[data-lbh],[data-scroll],[data-jump]',
    );
    if (!el) return;

    if (el.dataset.tab) {
      resetArmed = false;
      activeTab = el.dataset.tab as HubTab;
      render();
      callbacks.onTabChange(activeTab);
      return;
    }

    if (el.dataset.csub) {
      resetArmed = false;
      careerSubTab = el.dataset.csub as CareerSubTab;
      renderCareer();
      return;
    }

    if (el.dataset.carHoles) {
      career.setRoundLength(Number(el.dataset.carHoles) as HoleCount);
      return;
    }

    if (el.dataset.playEvent) {
      const ev = career.getSchedule().find((x) => x.id === el.dataset.playEvent);
      if (ev) callbacks.onStartCareerEvent(ev);
      return;
    }

    if (el.dataset.upSp) {
      const res = career.upgradeAttributeWithSP(el.dataset.upSp as AttributeKey);
      callbacks.onNotify(res.message, res.ok ? 'good' : 'hazard');
      return;
    }

    if (el.dataset.upCoin) {
      const res = career.upgradeAttributeWithCoins(el.dataset.upCoin as AttributeKey, (cost) => store.spendCoins(cost));
      callbacks.onNotify(res.message, res.ok ? 'good' : 'hazard');
      return;
    }

    if (el.dataset.act === 'advance-season') {
      const res = career.advanceToNextSeason();
      callbacks.onNotify(
        res.promotedToTour
          ? `WELCOME TO THE PRO TOUR! YEAR ${res.newYear} (+${res.bonusSp} SP)`
          : `YEAR ${res.newYear} STARTED (+${res.bonusSp} SP)`,
        'good',
      );
      return;
    }

    if (el.dataset.act === 'reset-career') {
      if (!resetArmed) {
        resetArmed = true;
        renderCareer();
        return;
      }
      resetArmed = false;
      career.resetCareer();
      careerSubTab = 'schedule';
      callbacks.onNotify('CAREER RESET — BACK TO Q-SCHOOL YEAR 1', 'info');
      return;
    }

    if (el.dataset.act === 'save-pro') {
      career.confirmCharacterCreated();
      activeTab = 'career';
      careerSubTab = 'schedule';
      render();
      callbacks.onTabChange('career');
      callbacks.onNotify(`${career.getState().profile.name.toUpperCase()} READY FOR Q-SCHOOL!`, 'good');
      return;
    }

    if (el.dataset.act === 'close-summary' || el.dataset.act === 'close-summary-train') {
      const toTrain = el.dataset.act === 'close-summary-train';
      summaryOutcome = null;
      activeTab = 'career';
      careerSubTab = toTrain ? 'train' : 'schedule';
      render();
      callbacks.onTabChange('career');
      return;
    }

    /* Character Creator controls */
    if (el.dataset.ccHand) {
      career.updateProfile({ handedness: el.dataset.ccHand as Handedness });
      return;
    }
    if (el.dataset.ccSkin) {
      career.updateProfile({ skinTone: el.dataset.ccSkin });
      return;
    }
    if (el.dataset.ccHair) {
      career.updateProfile({ hairStyle: el.dataset.ccHair as HairStyle });
      return;
    }
    if (el.dataset.ccHcolor) {
      career.updateProfile({ hairColor: el.dataset.ccHcolor });
      return;
    }
    if (el.dataset.ccFacial) {
      career.updateProfile({ facialHair: el.dataset.ccFacial as FacialHair });
      return;
    }
    if (el.dataset.ccBuild) {
      career.updateProfile({ build: el.dataset.ccBuild as BodyBuild });
      return;
    }
    if (el.dataset.ccHeight) {
      career.updateProfile({ height: el.dataset.ccHeight as GolferHeight });
      return;
    }
    if (el.dataset.ccArch) {
      career.updateProfile({ archetype: el.dataset.ccArch as GolferArchetype });
      return;
    }

    /* Pro Shop / Locker / Leaderboard */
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

  function onInput(e: Event): void {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    if (el.dataset.ccName === '1') {
      career.updateProfile({ name: el.value.slice(0, 16) });
    } else if (el.dataset.ccCountry === '1') {
      career.updateProfile({ country: el.value as CountryCode });
    }
  }

  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  root.addEventListener('change', onInput);
  const unsubProg = store.subscribe(() => render());
  const unsubCareer = career.subscribe(() => render());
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
    showTournamentSummary(outcome: CareerFinishOutcome) {
      summaryOutcome = outcome;
      activeTab = 'career';
      careerSubTab = 'schedule';
      visible = true;
      render();
      callbacks.onTabChange('career');
    },
    refresh() {
      render();
    },
    destroy() {
      unsubProg();
      unsubCareer();
      root.removeEventListener('click', onClick);
      root.removeEventListener('input', onInput);
      root.removeEventListener('change', onInput);
      root.remove();
    },
  };
}
