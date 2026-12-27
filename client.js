window.__ModuleLoader__.load({
  id: '@local/opencode-go-limits-dsh',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useState, useCallback } = React;

    const ROUTE_PATH = '/plugins/opencode-go-limits/usage';
    const HISTORY_PATH = '/plugins/opencode-go-limits/history';
    // Settings forms are keyed by the Loader entry id (entry.options.id), the same
    // key the core uses for "ui-chat", "ui-settings" and "locale"; the row id is
    // also the locale namespace and the sidebar tab kind.
    const NS = 'opencode-go-limits';
    const CONFIG_NAMESPACE = NS;
    const TAB_KIND = NS;
    const TAB_ID = '@local/opencode-go-limits-dsh/panel';
    const STYLE_ID = '@local/opencode-go-limits-dsh/styles';
    const DEFAULT_REFRESH_MS = 5 * 60 * 1000;
    const MIN_REFRESH_MS = 30000;
    const MAX_REFRESH_MS = 86400000;
    const HISTORY_AUTO_MS = 10 * 60 * 1000;
    const RETRY_MS = 15000;
    const RETRY_MAX_MS = 120000;
    // Above the Host's longest upstream budget (20s history export) so a slow
    // upstream surfaces the Host's JSON error instead of a client abort.
    const CLIENT_TIMEOUT_MS = 25000;

    const SHORT = { rolling: '5h', weekly: '7d', monthly: '30d' };
    const METER_KEYS = ['rolling', 'weekly', 'monthly'];

    const DICTIONARIES = {
      en: {
        title: 'OpenCode Go limits',
        rolling: '5 hours',
        weekly: 'Weekly',
        monthly: 'Monthly',
        resets: 'resets',
        resetting: 'resetting',
        limitReached: 'limit reached',
        updated: 'updated',
        statusOk: 'ok',
        unitMin: 'm',
        unitHour: 'h',
        unitDay: 'd',
        refresh: 'Refresh',
        endpoint: 'Endpoint',
        credential: 'Credential',
        every: 'refresh every',
        unavailable: 'Go limits unavailable',
        loading: 'Loading…',
        timedOut: 'timeout',
        openHint: 'Click for details',
        openPanel: 'Open the panel',
        guideHint: 'Usage for the OpenCode Go plan',
        usedThisMonth: 'Used this month',
        goUsage: 'Go usage',
        renews: 'renews',
        atCurrentPace: 'at current pace',
        averagePerDay: 'Average per day',
        perDay: 'per day',
        legendUsage: 'Usage',
        legendForecast: 'Forecast',
        legendLimit: 'Monthly limit',
        plan: 'Plan',
        historyUnavailable: 'Usage history unavailable',
        historyLoading: 'Loading history…',
      },
      ru: {
        title: 'Лимиты OpenCode Go',
        rolling: '5 часов',
        weekly: 'Неделя',
        monthly: 'Месяц',
        resets: 'сброс',
        resetting: 'сбрасывается',
        limitReached: 'лимит исчерпан',
        updated: 'обновлено',
        statusOk: 'норма',
        unitMin: 'м',
        unitHour: 'ч',
        unitDay: 'д',
        refresh: 'Обновить',
        endpoint: 'Адрес API',
        credential: 'Имя ключа',
        every: 'обновление каждые',
        unavailable: 'Лимиты Go недоступны',
        loading: 'Загрузка…',
        timedOut: 'таймаут',
        openHint: 'Нажмите, чтобы посмотреть детали',
        openPanel: 'Открыть панель',
        guideHint: 'Расход лимитов подписки OpenCode Go',
        usedThisMonth: 'Использовано за месяц',
        goUsage: 'Использование Go',
        renews: 'продление',
        atCurrentPace: 'при текущем темпе',
        averagePerDay: 'В среднем',
        perDay: 'в день',
        legendUsage: 'Использование',
        legendForecast: 'Прогноз',
        legendLimit: 'Месячный лимит',
        plan: 'План',
        historyUnavailable: 'История использования недоступна',
        historyLoading: 'Загрузка истории…',
      },
    };

    /* Mirrors the composer stat pills' own stylesheet: same theme tokens and
       metrics, so the plugin reads as part of the composer row. */
    const STYLES = `
.ogl_anchor{position:relative;min-width:0;display:inline-flex;font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px))}
.ogl_pill{box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;max-width:100%;padding:1px 8px;border:none;border-radius:var(--dsw-radius-sm);background:0 0;color:var(--dsw-alias-label-tertiary);font:inherit;font-variant-numeric:tabular-nums;line-height:inherit;white-space:nowrap;cursor:pointer}
.ogl_pill:hover,.ogl_pill[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}
.ogl_pill svg{flex:none;width:14px;height:14px}
.ogl_pill-critical{color:#d64545}
.ogl_label{min-width:0;overflow:hidden;text-overflow:ellipsis}
.ogl_sep{color:var(--dsw-alias-separator-primary);margin:0 6px}
.ogl_card{position:absolute;bottom:calc(100% + 8px);left:0;z-index:60;min-width:232px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);box-shadow:0 10px 28px rgba(0,0,0,.18);color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px;font-variant-numeric:tabular-nums;pointer-events:none}
.ogl_card-title{display:flex;align-items:center;gap:6px;margin-bottom:6px;font-weight:600;font-size:12px}
.ogl_card-title svg{width:14px;height:14px;flex:none;opacity:.8}
.ogl_row{display:grid;grid-template-columns:1fr auto;gap:2px 12px;padding:6px 0;border-top:1px solid var(--dsw-alias-separator-primary)}
.ogl_row:first-of-type{border-top:none}
.ogl_row-label{color:var(--dsw-alias-label-secondary)}
.ogl_row-value{text-align:right;font-weight:600}
.ogl_row-bar,.ogl_row-meta{grid-column:1 / -1}
.ogl_row-meta{color:var(--dsw-alias-label-tertiary);font-size:11px}
.ogl_bar{height:4px;border-radius:2px;overflow:hidden;background:var(--dsw-alias-border-l2)}
.ogl_bar-fill{height:100%;border-radius:2px;background:currentColor;opacity:.75}
.ogl_bar-fill-warn{background:#e0a526;opacity:1}
.ogl_bar-fill-critical{background:#d64545;opacity:1}
.ogl_card-open{pointer-events:auto;cursor:pointer}
.ogl_card-open:hover{border-color:var(--dsw-alias-border-l3)}
.ogl_card-action{width:100%;margin-top:8px;text-align:center}
.ogl_button:focus-visible{outline:2px solid var(--dsw-alias-border-l3);outline-offset:2px}
.ogl_panel{padding:14px 16px;color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px;font-variant-numeric:tabular-nums;overflow-y:auto}
.ogl_panel-head{display:flex;align-items:center;gap:8px;margin-bottom:8px;font-weight:600;font-size:13px}
.ogl_panel-head svg{width:16px;height:16px;flex:none;opacity:.8}
.ogl_panel-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:14px}
.ogl_panel-meta{margin-top:12px;color:var(--dsw-alias-label-caption);font-size:11px;line-height:16px}
.ogl_chart{margin:8px 0 4px;padding:10px 0 2px;border-top:1px solid var(--dsw-alias-separator-primary)}
.ogl_chart-title{font-size:16px;line-height:22px;font-weight:600}
.ogl_chart-sub{margin:2px 0 6px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
.ogl_chart svg{display:block;width:100%;height:auto;overflow:visible}
.ogl_chart-legend{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 10px;margin-top:4px;color:var(--dsw-alias-label-secondary);font-size:10px}
.ogl_chart-legend span{display:inline-flex;align-items:center;gap:4px}
.ogl_swatch{display:inline-block;width:10px;height:2px;border-radius:1px}
.ogl_swatch-usage{background:#3fb950}
.ogl_swatch-forecast{background:#e0a526}
.ogl_swatch-limit{height:0;border-top:2px dashed var(--dsw-alias-label-tertiary)}
.ogl_chart-foot{display:flex;justify-content:space-between;gap:8px;margin-top:6px;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.ogl_chart-error{color:#d64545;font-size:11px;padding:8px 0}
.ogl_chart-muted{color:var(--dsw-alias-label-tertiary);font-size:11px;padding:8px 0}
.ogl_button{padding:3px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm);background:0 0;color:inherit;font:inherit;font-size:11px;cursor:pointer}
.ogl_button:hover{background:var(--dsw-alias-interactive-bg-hover)}
.ogl_muted{color:var(--dsw-alias-label-tertiary)}
.ogl_error{color:#d64545}
`;

    /** Insert or refresh the plugin stylesheet, returning the disposer that removes it. */
    function ensureStyles() {
      if (typeof document === 'undefined') return () => {};
      const selector = `style[data-plugin-css="${STYLE_ID}"]`;
      let tag = document.querySelector(selector);
      if (tag === null) {
        tag = document.createElement('style');
        tag.dataset.plugin = '@local/opencode-go-limits-dsh';
        tag.dataset.pluginCss = STYLE_ID;
        document.head.appendChild(tag);
      }
      // A reinstall can carry edited CSS: refresh the text instead of keeping the
      // stale tag that the guard would otherwise preserve forever.
      if (tag.textContent !== STYLES) tag.textContent = STYLES;
      return () => { if (tag !== null && tag.parentNode !== null) tag.parentNode.removeChild(tag); };
    }

    function useRowConfig(ctx) {
      const [value, setValue] = useState({});
      useEffect(() => {
        let form;
        try { form = ctx.configForms && ctx.configForms.get(CONFIG_NAMESPACE); } catch (e) { form = undefined; }
        if (!form) return undefined;
        const read = () => {
          try { setValue((form.getSnapshot() && form.getSnapshot().value) || {}); } catch (e) { /* keep last */ }
        };
        read();
        if (typeof form.subscribe !== 'function') return undefined;
        try { return form.subscribe(read); } catch (e) { return undefined; }
      }, [ctx]);
      return value;
    }

    /** Back off 15s, 30s, 60s, 120s — never past the configured poll interval. */
    function retryDelay(attempt, refreshMs) {
      return Math.max(RETRY_MS, Math.min(RETRY_MS * 2 ** Math.min(attempt, 8), RETRY_MAX_MS, refreshMs));
    }

    /** A timer delay above 2^31-1 ms becomes 0 ms, so clamp it before scheduling. */
    function refreshInterval(config) {
      const seconds = config ? Number(config.refreshSeconds) : NaN;
      const ms = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : DEFAULT_REFRESH_MS;
      return Math.min(Math.max(ms, MIN_REFRESH_MS), MAX_REFRESH_MS);
    }

    function useUsage(refreshMs, t) {
      const [usage, setUsage] = useState(null);
      const [error, setError] = useState(null);
      const [updatedAt, setUpdatedAt] = useState(null);
      const [nonce, setNonce] = useState(0);
      const forceRef = React.useRef(false);

      useEffect(() => {
        let cancelled = false;
        let timer;
        let controller;
        let attempt = 0;

        // One timer at a time: the next poll is scheduled only after the current
        // one settles, so a failing route can never grow a second polling chain.
        const load = async () => {
          if (cancelled) return;
          controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
          const force = forceRef.current;
          forceRef.current = false;
          let delay = refreshMs;
          try {
            const res = await fetch(force ? `${ROUTE_PATH}?force=1` : ROUTE_PATH, {
              headers: { accept: 'application/json' },
              signal: controller.signal,
            });
            const json = await res.json().catch(() => null);
            if (!res.ok) throw new Error((json && json.error) || `HTTP ${res.status}`);
            if (cancelled) return;
            setUsage((json && json.usage) || null);
            setError(null);
            setUpdatedAt(new Date());
            attempt = 0;
          } catch (e) {
            if (cancelled) return;
            setError(e && e.name === 'AbortError' ? t('timedOut') : String((e && e.message) || e));
            // Back off on every failure: a missing credential or a route that is
            // briefly absent recovers within seconds, and the growing delay stops
            // the "retry every 15 seconds forever" behaviour for a persistent one.
            delay = retryDelay(attempt, refreshMs);
            attempt += 1;
          } finally {
            clearTimeout(timeout);
          }
          if (!cancelled) timer = setTimeout(load, delay);
        };

        load();
        return () => {
          cancelled = true;
          clearTimeout(timer);
          if (controller) controller.abort();
        };
      }, [refreshMs, nonce]);

      const refresh = useCallback(() => {
        forceRef.current = true;
        setNonce(n => n + 1);
      }, []);
      return { usage, error, updatedAt, refresh };
    }

    /** Monthly history from the export route; same timer discipline as usage. */
    function useHistory(refreshMs, t) {
      const [history, setHistory] = useState(null);
      const [error, setError] = useState(null);
      const [nonce, setNonce] = useState(0);
      const forceRef = React.useRef(false);

      useEffect(() => {
        let cancelled = false;
        let timer;
        let controller;
        let attempt = 0;
        const autoMs = Math.max(refreshMs, HISTORY_AUTO_MS);

        const load = async () => {
          if (cancelled) return;
          controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
          const force = forceRef.current;
          forceRef.current = false;
          let delay = autoMs;
          try {
            const res = await fetch(force ? `${HISTORY_PATH}?force=1` : HISTORY_PATH, {
              headers: { accept: 'application/json' },
              signal: controller.signal,
            });
            const json = await res.json().catch(() => null);
            if (!res.ok) throw new Error((json && json.error) || `HTTP ${res.status}`);
            if (cancelled) return;
            setHistory(json);
            setError(null);
            attempt = 0;
          } catch (e) {
            if (cancelled) return;
            setError(e && e.name === 'AbortError' ? t('timedOut') : String((e && e.message) || e));
            delay = retryDelay(attempt, autoMs);
            attempt += 1;
          } finally {
            clearTimeout(timeout);
          }
          if (!cancelled) timer = setTimeout(load, delay);
        };

        load();
        return () => {
          cancelled = true;
          clearTimeout(timer);
          if (controller) controller.abort();
        };
      }, [refreshMs, nonce]);

      const refresh = useCallback(() => {
        forceRef.current = true;
        setNonce(n => n + 1);
      }, []);
      return { history, error, refresh };
    }

    const percent = (meter) => Math.max(0, Math.min(100, Number(meter.percent) || 0));
    const critical = (meter) => meter.status === 'rate-limited' || percent(meter) >= 90;
    const warn = (meter) => !critical(meter) && percent(meter) >= 70;
    const fillClass = (meter) => critical(meter) ? 'ogl_bar-fill ogl_bar-fill-critical' : warn(meter) ? 'ogl_bar-fill ogl_bar-fill-warn' : 'ogl_bar-fill';

    function resetText(iso, t) {
      if (!iso) return '';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '';
      const diff = d.getTime() - Date.now();
      if (diff <= 0) return t('resetting');
      const mins = Math.round(diff / 60000);
      const hours = Math.round(mins / 60);
      if (mins < 60) return `${t('resets')} ${mins}${t('unitMin')}`;
      if (hours < 48) return `${t('resets')} ${hours}${t('unitHour')}`;
      return `${t('resets')} ${Math.round(hours / 24)}${t('unitDay')}`;
    }

    /** Upstream status text; "ok" is spelled only where the row wants a value. */
    function statusText(meter, t, showOk) {
      if (meter.status === 'rate-limited') return t('limitReached');
      if (!meter.status || meter.status === 'ok') return showOk ? t('statusOk') : '';
      return String(meter.status);
    }

    function resetDetail(iso, t) {
      if (!iso) return '';
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return '';
      return `${resetText(iso, t)} · ${date.toLocaleString()}`;
    }

    /** Compact original terminal-prompt mark; not the OpenCode trademark. */
    function Mark() {
      return h('svg', { viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', {
          d: 'M4.5 5.25 7.25 8 4.5 10.75',
          stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        }),
        h('path', { d: 'M8.75 10.75h3', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' }),
      );
    }

    function MeterRow({ meterKey, meter, t }) {
      return h('div', { className: 'ogl_row' },
        h('span', { className: 'ogl_row-label' }, t(meterKey)),
        h('span', { className: 'ogl_row-value' }, `${percent(meter)}%`),
        h('div', { className: 'ogl_row-bar' }, h('div', { className: 'ogl_bar' },
          h('div', { className: fillClass(meter), style: { width: `${percent(meter)}%` } }))),
        h('div', { className: 'ogl_row-meta' },
          [statusText(meter, t, false), resetText(meter.resetsAt, t)]
            .filter(Boolean).join(' · ')),
      );
    }

    function Card({ usage, t, onOpenPanel }) {
      const actionRef = React.useRef(null);
      // Focus the action, not the container: a dialog keeps its meters readable and
      // the button is the one thing a keyboard user needs to reach.
      useEffect(() => { if (actionRef.current !== null) actionRef.current.focus(); }, []);
      return h('div', {
        className: 'ogl_card ogl_card-open',
        role: 'dialog',
        'aria-label': t('title'),
        onClick: onOpenPanel,
      },
        h('div', { className: 'ogl_card-title' }, h(Mark), t('title')),
        ...METER_KEYS.filter(k => usage[k]).map(k => h(MeterRow, { key: k, meterKey: k, meter: usage[k], t })),
        h('button', {
          ref: actionRef,
          type: 'button',
          className: 'ogl_button ogl_card-action',
          onClick: (event) => { event.stopPropagation(); onOpenPanel(); },
        }, t('openPanel')),
      );
    }

    function Widget({ ctx, t }) {
      const config = useRowConfig(ctx);
      const refreshMs = refreshInterval(config);
      const { usage, error } = useUsage(refreshMs, t);
      const [open, setOpen] = useState(false);
      const rootRef = React.useRef(null);
      const pillRef = React.useRef(null);

      const openPanel = useCallback(() => {
        setOpen(false);
        // Focus the pill before opening: the panel may take focus itself, and a later
        // focus() here would pull the user back out of it.
        if (pillRef.current !== null) pillRef.current.focus();
        try { ctx.sidebarRight.openTab(TAB_KIND); } catch (e) { /* no session context */ }
      }, [ctx]);

      const closeCard = useCallback(() => {
        setOpen(false);
        if (pillRef.current !== null) pillRef.current.focus();
      }, []);

      useEffect(() => {
        if (!open) return undefined;
        const onPointerDown = (event) => {
          if (rootRef.current !== null && !rootRef.current.contains(event.target)) setOpen(false);
        };
        const onKeyDown = (event) => { if (event.key === 'Escape') closeCard(); };
        document.addEventListener('pointerdown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
          document.removeEventListener('pointerdown', onPointerDown);
          document.removeEventListener('keydown', onKeyDown);
        };
      }, [open, rootRef, closeCard]);

      let label;
      if (error !== null) label = t('unavailable');
      else if (usage === null) label = '···';
      else {
        label = [];
        METER_KEYS.filter(k => usage[k]).forEach((k, i) => {
          if (i > 0) label.push(h('span', { key: `${k}-sep`, className: 'ogl_sep' }, '·'));
          label.push(h('span', { key: k }, `${SHORT[k]} ${percent(usage[k])}%`));
        });
      }

      return h('span', {
        ref: rootRef,
        className: 'ogl_anchor',
      },
        h('button', {
          ref: pillRef,
          type: 'button',
          className: `ogl_pill${error !== null ? ' ogl_pill-critical' : ''}`,
          'aria-expanded': open && usage !== null,
          'aria-haspopup': 'dialog',
          'aria-label': error !== null ? `${t('unavailable')}: ${error}` : t('title'),
          title: error !== null ? error : t('openHint'),
          onClick: () => { if (usage !== null) setOpen(value => !value); },
        },
          h(Mark),
          h('span', { className: 'ogl_label' }, label),
        ),
        open && usage !== null ? h(Card, { usage, t, onOpenPanel: openPanel }) : null,
      );
    }

    function HistoryChart({ history, t }) {
      const W = 360;
      const H = 196;
      const pad = { left: 32, right: 8, top: 10, bottom: 24 };
      const plotW = W - pad.left - pad.right;
      const plotH = H - pad.top - pad.bottom;
      const startMs = new Date(history.periodStart).getTime();
      const endMs = new Date(history.resetsAt).getTime();
      const days = Array.isArray(history.days) ? history.days : [];
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || days.length === 0) return null;

      const nowMs = Math.min(Math.max(Date.now(), startMs), endMs);
      const used = Number(history.usedPercent) || 0;
      const projected = Number(history.projectedPercent) || 0;
      const maxY = Math.max(150, Math.ceil(Math.max(projected, used, 100) / 50) * 50);
      const x = (ms) => pad.left + ((Math.min(Math.max(ms, startMs), endMs) - startMs) / (endMs - startMs)) * plotW;
      const y = (value) => pad.top + plotH * (1 - Math.max(0, value) / maxY);
      const fmt = (value, digits = 0) => new Intl.NumberFormat(undefined, {
        minimumFractionDigits: digits, maximumFractionDigits: digits,
      }).format(value);

      const points = [{ x: x(startMs), y: y(0) }];
      days.forEach((entry, index) => {
        const last = index === days.length - 1;
        const dayStart = new Date(`${entry.day}T00:00:00.000Z`).getTime();
        const xMs = last ? nowMs : Math.min(nowMs, dayStart + 86400000);
        points.push({ x: x(xMs), y: y(Number(entry.cumulative) || 0) });
      });
      const lastPoint = points[points.length - 1];
      const forecastEnd = { x: x(endMs), y: y(projected) };
      const toPath = (list) => list.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      const baseline = y(0);

      const ticks = [];
      for (let value = 0; value <= maxY; value += 50) ticks.push(value);
      const xTickCount = 4;
      const xTicks = [];
      for (let i = 0; i < xTickCount; i += 1) {
        const ms = startMs + ((endMs - startMs) * i) / (xTickCount - 1);
        const label = new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
        xTicks.push({ ms, label, anchor: i === 0 ? 'start' : i === xTickCount - 1 ? 'end' : 'middle' });
      }

      const renewLabel = new Date(endMs).toLocaleDateString(undefined, {
        day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
      });

      return h('div', { className: 'ogl_chart' },
        h('div', { className: 'ogl_chart-title' }, `${t('usedThisMonth')}: ${fmt(used)}%`),
        h('div', { className: 'ogl_chart-sub' },
          `${t('goUsage')} · ${t('renews')} ${renewLabel} · ${t('atCurrentPace')}: ${fmt(Math.round(projected))}%`),
        h('svg', {
          viewBox: `0 0 ${W} ${H}`,
          role: 'img',
          'aria-label': `${t('usedThisMonth')} ${fmt(used)}%, ${t('atCurrentPace')} ${fmt(Math.round(projected))}%`,
        },
          // Grid and y labels.
          ...ticks.map(value => h('g', { key: `y-${value}` },
            h('line', {
              x1: pad.left, x2: W - pad.right,
              y1: y(value), y2: y(value),
              stroke: 'var(--dsw-alias-separator-primary)',
              strokeWidth: value === 100 ? 1 : 0.7,
              strokeDasharray: value === 100 ? '4 4' : undefined,
              opacity: value === 100 ? 0.9 : 0.45,
            }),
            h('text', {
              x: pad.left - 5, y: y(value) + 3, textAnchor: 'end',
              fontSize: 9, fill: 'var(--dsw-alias-label-tertiary)',
            }, `${value} %`),
          )),
          // Area under historical usage.
          h('polygon', {
            points: `${toPath(points)} ${lastPoint.x.toFixed(1)},${baseline.toFixed(1)} ${points[0].x.toFixed(1)},${baseline.toFixed(1)}`,
            fill: '#3fb950', opacity: 0.1,
          }),
          // Forecast area.
          h('polygon', {
            points: `${lastPoint.x.toFixed(1)},${lastPoint.y.toFixed(1)} ${forecastEnd.x.toFixed(1)},${forecastEnd.y.toFixed(1)} ${forecastEnd.x.toFixed(1)},${baseline.toFixed(1)} ${lastPoint.x.toFixed(1)},${baseline.toFixed(1)}`,
            fill: '#e0a526', opacity: 0.08,
          }),
          // History and forecast lines.
          h('polyline', {
            points: toPath(points), fill: 'none', stroke: '#3fb950',
            strokeWidth: 2, strokeLinejoin: 'round', strokeLinecap: 'round',
          }),
          h('line', {
            x1: lastPoint.x, y1: lastPoint.y, x2: forecastEnd.x, y2: forecastEnd.y,
            stroke: '#e0a526', strokeWidth: 2, strokeLinecap: 'round',
          }),
          h('circle', {
            cx: lastPoint.x, cy: lastPoint.y, r: 3.5,
            fill: 'var(--dsw-alias-bg-layer-1)', stroke: '#3fb950', strokeWidth: 2,
          }),
          h('circle', {
            cx: forecastEnd.x, cy: forecastEnd.y, r: 3,
            fill: 'var(--dsw-alias-bg-layer-1)', stroke: '#e0a526', strokeWidth: 2,
          }),
          h('text', {
            x: forecastEnd.x, y: forecastEnd.y - 8, textAnchor: 'end',
            fontSize: 10, fontWeight: 600, fill: '#e0a526',
          }, `${fmt(Math.round(projected))} %`),
          // X labels.
          ...xTicks.map(tick => h('text', {
            key: `x-${tick.ms}`,
            x: x(tick.ms), y: H - 6, textAnchor: tick.anchor,
            fontSize: 9, fill: 'var(--dsw-alias-label-tertiary)',
          }, tick.label)),
        ),
        h('div', { className: 'ogl_chart-legend' },
          h('span', null, h('i', { className: 'ogl_swatch ogl_swatch-usage' }), t('legendUsage')),
          h('span', null, h('i', { className: 'ogl_swatch ogl_swatch-forecast' }), t('legendForecast')),
          h('span', null, h('i', { className: 'ogl_swatch ogl_swatch-limit' }), t('legendLimit')),
        ),
        h('div', { className: 'ogl_chart-foot' },
          h('span', null, `${t('averagePerDay')} `, h('b', null, `${fmt(Number(history.avgPerDay) || 0, 1)} %`), ` ${t('perDay')}`),
          h('span', null, `${t('plan')}: ${history.plan}`),
        ),
      );
    }

    function Panel({ ctx, t }) {
      const config = useRowConfig(ctx);
      const refreshMs = refreshInterval(config);
      const { usage, error, updatedAt, refresh } = useUsage(refreshMs, t);
      const historyState = useHistory(refreshMs, t);
      const refreshAll = useCallback(() => {
        refresh();
        historyState.refresh();
      }, [refresh, historyState.refresh]);

      return h('div', { className: 'ogl_panel' },
        h('div', { className: 'ogl_panel-head' }, h(Mark), t('title')),
        historyState.error !== null
          ? h('div', { className: 'ogl_chart-error' }, `${t('historyUnavailable')}: ${historyState.error}`)
          : historyState.history === null
            ? h('div', { className: 'ogl_chart-muted' }, t('historyLoading'))
            : h(HistoryChart, { history: historyState.history, t }),
        error !== null
          ? h('div', { className: 'ogl_error' }, `${t('unavailable')}: ${error}`)
          : usage === null
            ? h('div', { className: 'ogl_muted' }, t('loading'))
            : METER_KEYS.filter(k => usage[k]).map(k => {
              const meter = usage[k];
              return h('div', { key: k, className: 'ogl_row' },
                h('span', { className: 'ogl_row-label' }, t(k)),
                h('span', { className: 'ogl_row-value' }, `${percent(meter)}%`),
                h('div', { className: 'ogl_row-bar' }, h('div', { className: 'ogl_bar' },
                  h('div', { className: fillClass(meter), style: { width: `${percent(meter)}%` } }))),
                h('div', { className: 'ogl_row-meta' },
                  [statusText(meter, t, true), resetDetail(meter.resetsAt, t)]
                    .filter(Boolean).join(' · ')),
              );
            }),
        h('div', { className: 'ogl_panel-foot' },
          h('span', { className: 'ogl_muted', style: { fontSize: 11 } },
            [updatedAt ? `${t('updated')} ${updatedAt.toLocaleTimeString()}` : null,
              `${t('every')} ${Math.round(refreshMs / 1000)}s`].filter(Boolean).join(' · ')),
          h('button', { type: 'button', className: 'ogl_button', onClick: refreshAll }, t('refresh')),
        ),
        h('div', { className: 'ogl_panel-meta' },
          h('div', null, `${t('endpoint')}: ${(config && config.endpoint) || '—'}`),
          h('div', null, `${t('credential')}: ${(config && config.apiKeyEnv) || '—'}`),
        ),
      );
    }

    return {
      inject: ['slots', 'locale', 'configForms', 'sidebarRight', 'sidebarRightTabs'],
      apply(ctx) {
        ctx.effect(() => ensureStyles(), 'opencode-go-limits: stylesheet');

        const locale = ctx.locale;
        let t = (key) => key;
        try {
          if (locale && typeof locale.register === 'function') {
            ctx.effect(() => locale.register(NS, DICTIONARIES), 'opencode-go-limits: dictionaries');
          }
          if (locale && typeof locale.bind === 'function') t = locale.bind(NS);
        } catch (e) { /* keep the key-echoing fallback */ }

        try {
          ctx.effect(() => ctx.sidebarRightTabs.register({
            id: TAB_ID,
            kind: TAB_KIND,
            title: () => t('title'),
            guide: [{ id: 'open', order: 70, title: () => t('title'), description: () => t('guideHint') }],
          }), 'opencode-go-limits: sidebar tab type');

          ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
            name: 'sidebar.right.pane.tab',
            key: TAB_ID,
          }, () => h(Panel, { ctx, t })));
        } catch (e) {
          console.warn('opencode-go-limits: sidebar panel unavailable', e);
        }

        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'opencode-go-limits',
          order: 6,
        }, () => h(Widget, { ctx, t })));
      },
    };
  },
});
