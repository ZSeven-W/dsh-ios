/**
 * DSH 0.4 native right-sidebar integration (`sidebarRight` + `sidebarRightTabs`).
 *
 * When the host exposes `sidebarRight` and `sidebarRightTabs` (DSH 0.4+), the
 * simulator surface lives directly inside the native Dockkit right sidebar as:
 *   1. A resource tab (`dsh-resource://ios-simulator/session/<sessionId>/<callId>`)
 *      opened by clicking a simulator tool row, by auto-open on `ios_sim_boot` /
 *      `ios_real_start_wda`, or by clicking the composer input-dock status capsule.
 *   2. A `+` guide launcher (`@zseven-w/dsh-ios/panel`) so users can open the
 *      live simulator surface directly from the right sidebar's new-tab guide.
 *
 * Uses purely structural types so the plugin keeps zero compile-time or runtime
 * dependency on `@deepseek-ai/dsh-client-ui-sidebar-right` and degrades cleanly
 * to the legacy page-owned panel host on DSH < 0.4.
 */

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import { simCopy, type SimLocale } from './copy.js'
import { requestSimStatus, type SimStreamStatus } from './protocol.js'
import { SimulatorPanel } from './sim-panel.js'
import {
  simulatorPanelRequestKey,
  simSwitchedPanelRequestOf,
  type SimulatorPanelRequest,
  type SimulatorPanelStore,
} from './sim-panel-host.js'
import {
  registerSimPanelSource,
  resolveSimPanelSource,
  simPanelSourcesSnapshot,
  simPanelSourcesVersion,
  subscribeSimPanelSources,
} from './sim-panel-trigger.js'
import { simStreamStatusRequestOf } from './sim-status-capsule.js'
import { SIM_DEVICE_PICKER_KEYFRAMES } from './sim-device-picker.js'
import type { SimSwitchResponse } from './protocol.js'

export const SIM_SIDEBAR_RESOURCE_PREFIX = 'dsh-resource://ios-simulator/session/'
export const SIM_SIDEBAR_TAB_ID = '@zseven-w/dsh-ios'
export const SIM_SIDEBAR_TAB_KIND = 'ios-simulator'
export const SIM_SIDEBAR_LAUNCHER_ID = '@zseven-w/dsh-ios/panel'
export const SIM_SIDEBAR_LAUNCHER_KIND = 'ios-simulator-launcher'

/** Build a canonical `dsh-resource://ios-simulator/...` address for one call. */
export function simSidebarResourceAddress(sessionId: string, callId: string): string {
  const safeSession = sessionId !== '' ? sessionId : 'default'
  const safeCall = callId !== '' ? callId : 'live'
  return `${SIM_SIDEBAR_RESOURCE_PREFIX}${encodeURIComponent(safeSession)}/${encodeURIComponent(safeCall)}`
}

/** Parse a `dsh-resource://ios-simulator/session/<sessionId>/<callId>` address. */
export function parseSimSidebarResourceAddress(
  address: string,
): { sessionId: string; callId: string } | undefined {
  if (!address.startsWith(SIM_SIDEBAR_RESOURCE_PREFIX)) return undefined
  const [session, call, extra] = address.slice(SIM_SIDEBAR_RESOURCE_PREFIX.length).split('/')
  if (!session || !call || extra !== undefined) return undefined
  try {
    return { sessionId: decodeURIComponent(session), callId: decodeURIComponent(call) }
  } catch {
    return undefined
  }
}

export function SimSidebarIcon(props?: { size?: number }): React.JSX.Element {
  const size = props?.size ?? 16
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
      <line x1="10" y1="5.5" x2="14" y2="5.5" />
      <circle cx="12" cy="18.5" r="0.7" fill="currentColor" />
    </svg>
  )
}

/** Structural face of DSH 0.4 `ctx.sidebarRight`. */
export interface SidebarRightServiceLike {
  openResource(address: string, options?: Record<string, unknown>): void
  registerCloseHandler?: (kind: string, handler: () => void) => () => void
}

/** Structural face of DSH 0.4 `ctx.sidebarRightTabs`. */
export interface SidebarRightTabsLike {
  register(definition: {
    id: string
    kind: string
    patterns?: readonly string[]
    priority?: 'extension' | 'builtin' | 'fallback'
    keepMounted?: boolean
    canOpen?: (address: string) => boolean
    title: (address: string) => string
    guide?: ReadonlyArray<{
      id: string
      order: number
      title: () => string
      description?: () => string
      icon?: (props?: { size?: number }) => React.JSX.Element
    }>
  }): () => void
}

export interface SimSidebarTabRuntimeOptions {
  store: SimulatorPanelStore
  subscribeTheme: (notify: () => void) => () => unknown
  getColorScheme: () => 'light' | 'dark'
  subscribeLocale: (notify: () => void) => () => unknown
  getLocale: () => string
}

const TAB_CONTAINER_STYLES: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  height: '100%',
  minHeight: 0,
  minWidth: 0,
  overflow: 'hidden',
}

const LAUNCHER_EMPTY_STYLES: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 10,
  height: '100%',
  padding: '24px 20px',
  textAlign: 'center',
  color: 'var(--dsw-alias-label-secondary, #888)',
  fontSize: 13,
}

const LAUNCHER_BTN_STYLES: CSSProperties = {
  font: 'inherit',
  fontSize: 12,
  padding: '5px 12px',
  borderRadius: 6,
  border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.3))',
  background: 'var(--dsw-alias-bg-layer-1, transparent)',
  color: 'var(--dsw-alias-label-primary, inherit)',
  cursor: 'pointer',
}

function readTabAddressAndClose(props: Record<string, unknown>): {
  address: string
  closeTab: (() => void) | undefined
} {
  const useTabInfo = typeof props.useTabInfo === 'function'
    ? props.useTabInfo as () => {
        tab?: {
          contentId?: string
          navigation?: { address?: string }
          actions?: { close?: () => void }
        }
      }
    : undefined
  const info = useTabInfo?.()
  const address = typeof info?.tab?.contentId === 'string'
    ? info.tab.contentId
    : typeof info?.tab?.navigation?.address === 'string'
      ? info.tab.navigation.address
      : typeof props.address === 'string'
        ? props.address
        : ''
  const closeTab = typeof info?.tab?.actions?.close === 'function'
    ? () => info.tab?.actions?.close?.()
    : undefined
  return { address, closeTab }
}

function pickLatestSessionSource(sessionId: string): SimulatorPanelRequest | undefined {
  const all = simPanelSourcesSnapshot()
  let best: SimulatorPanelRequest | undefined
  let bestTime = -1
  for (const src of all) {
    if (sessionId !== '' && src.sessionId !== sessionId) continue
    const t = typeof src.block?.time === 'number' ? src.block.time : 0
    if (t >= bestTime) {
      bestTime = t
      best = src
    }
  }
  return best
}

function useDeviceSwitchedHandler(
  request: SimulatorPanelRequest | undefined,
  store: SimulatorPanelStore,
): (result: SimSwitchResponse) => void {
  return useCallback((result: SimSwitchResponse): void => {
    if (request === undefined) return
    const next = simSwitchedPanelRequestOf(request, result)
    store.replaceOpen(next)
    registerSimPanelSource({
      sessionId: next.sessionId,
      callId: next.callId,
      toolName: next.toolName,
      block: next.block,
    })
  }, [request, store])
}

/** Mounted body for `dsh-resource://ios-simulator/**` inside DSH 0.4's right sidebar. */
export function SimSidebarTabBody(
  props: Record<string, unknown> & { runtime: SimSidebarTabRuntimeOptions },
): React.JSX.Element {
  const { runtime } = props
  const { address, closeTab } = readTabAddressAndClose(props)
  const parsed = parseSimSidebarResourceAddress(address)
  const store = runtime.store
  const activeRequest = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const sizeMode = useSyncExternalStore(store.subscribe, store.getSizeMode, store.getSizeMode)
  const frameStyle = useSyncExternalStore(store.subscribe, store.getFrameStyle, store.getFrameStyle)
  const colorScheme = useSyncExternalStore(runtime.subscribeTheme, runtime.getColorScheme, runtime.getColorScheme)
  const localeRaw = useSyncExternalStore(runtime.subscribeLocale, runtime.getLocale, runtime.getLocale)
  const locale: SimLocale = localeRaw === 'zh' ? 'zh' : 'en'
  const copy = simCopy(locale)

  const resolvedFromCall = parsed !== undefined ? resolveSimPanelSource(parsed.callId) : undefined
  const request = (activeRequest !== undefined && (parsed === undefined || activeRequest.callId === parsed.callId))
    ? activeRequest
    : resolvedFromCall ?? activeRequest ?? pickLatestSessionSource(parsed?.sessionId ?? '')

  const handleDeviceSwitched = useDeviceSwitchedHandler(request, store)
  const handleClose = useCallback((): void => {
    store.close()
    closeTab?.()
  }, [store, closeTab])

  if (request === undefined) {
    return (
      <div style={LAUNCHER_EMPTY_STYLES} data-sim-sidebar-empty="true">
        <SimSidebarIcon size={24} />
        <div style={{ fontWeight: 600, color: 'var(--dsw-alias-label-primary, inherit)' }}>{copy.simulator}</div>
        <div>{copy.noPreview}</div>
      </div>
    )
  }

  return (
    <div style={TAB_CONTAINER_STYLES} data-simulator-panel-surface="sidebar-right">
      <SimulatorPanel
        key={simulatorPanelRequestKey(request)}
        toolName={request.toolName}
        block={request.block}
        sessionId={request.sessionId}
        colorScheme={colorScheme}
        locale={locale}
        onClose={handleClose}
        sizeMode={sizeMode}
        onSizeModeChange={store.setSizeMode}
        frameStyle={frameStyle}
        onFrameStyleChange={store.setFrameStyle}
        onDeviceSwitched={handleDeviceSwitched}
      />
    </div>
  )
}

/** Mounted body for the `+` right-sidebar guide launcher (`@zseven-w/dsh-ios/panel`). */
export function SimSidebarLauncherBody(
  props: Record<string, unknown> & { runtime: SimSidebarTabRuntimeOptions; sessionId?: string },
): React.JSX.Element {
  const { runtime } = props
  const { closeTab } = readTabAddressAndClose(props)
  const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
  const store = runtime.store
  const activeRequest = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const sizeMode = useSyncExternalStore(store.subscribe, store.getSizeMode, store.getSizeMode)
  const frameStyle = useSyncExternalStore(store.subscribe, store.getFrameStyle, store.getFrameStyle)
  const sourcesVersion = useSyncExternalStore(
    subscribeSimPanelSources,
    simPanelSourcesVersion,
    simPanelSourcesVersion,
  )
  const colorScheme = useSyncExternalStore(runtime.subscribeTheme, runtime.getColorScheme, runtime.getColorScheme)
  const localeRaw = useSyncExternalStore(runtime.subscribeLocale, runtime.getLocale, runtime.getLocale)
  const locale: SimLocale = localeRaw === 'zh' ? 'zh' : 'en'
  const copy = simCopy(locale)

  const [polledStatus, setPolledStatus] = useState<SimStreamStatus>()
  const [checking, setChecking] = useState(false)

  const refreshStatus = useCallback((): void => {
    setChecking(true)
    void requestSimStatus(fetch).then(status => {
      setPolledStatus(status)
      if (status.running) {
        store.open(simStreamStatusRequestOf(status, sessionId))
      }
    }).catch(() => {}).finally(() => { setChecking(false) })
  }, [sessionId, store])

  useEffect(() => {
    if (activeRequest !== undefined) return
    refreshStatus()
  }, [activeRequest, refreshStatus])

  const sessionSource = sourcesVersion >= 0 ? pickLatestSessionSource(sessionId) : undefined
  const statusRequest = polledStatus?.running ? simStreamStatusRequestOf(polledStatus, sessionId) : undefined
  const request = activeRequest ?? sessionSource ?? statusRequest

  const handleDeviceSwitched = useDeviceSwitchedHandler(request, store)
  const handleClose = useCallback((): void => {
    store.close()
    closeTab?.()
  }, [store, closeTab])

  if (request === undefined) {
    return (
      <div style={LAUNCHER_EMPTY_STYLES} data-sim-sidebar-launcher="empty">
        <SimSidebarIcon size={24} />
        <div style={{ fontWeight: 600, color: 'var(--dsw-alias-label-primary, inherit)' }}>{copy.simulator}</div>
        <div>{locale === 'zh' ? '当前没有运行中的模拟器画面，可让 Agent 调用 ios_sim_boot 启动。' : 'No live simulator stream yet — ask the agent to run ios_sim_boot.'}</div>
        <button type="button" style={LAUNCHER_BTN_STYLES} disabled={checking} onClick={refreshStatus}>
          {checking ? copy.connecting : copy.refresh}
        </button>
      </div>
    )
  }

  return (
    <div style={TAB_CONTAINER_STYLES} data-simulator-panel-surface="sidebar-right">
      <SimulatorPanel
        key={simulatorPanelRequestKey(request)}
        toolName={request.toolName}
        block={request.block}
        sessionId={request.sessionId}
        colorScheme={colorScheme}
        locale={locale}
        onClose={handleClose}
        sizeMode={sizeMode}
        onSizeModeChange={store.setSizeMode}
        frameStyle={frameStyle}
        onFrameStyleChange={store.setFrameStyle}
        onDeviceSwitched={handleDeviceSwitched}
      />
    </div>
  )
}

export interface InstalledSimSidebarRight {
  open: (request: SimulatorPanelRequest) => boolean
  openIfIdle: (request: SimulatorPanelRequest) => boolean
  dispose: () => void
}

/**
 * Mount DSH 0.4 native right-sidebar resource + launcher tabs.
 * Bridges `simulatorPanelStore()` so clicks on tool rows, auto-open, and the
 * composer status capsule all reveal the native right-sidebar tab.
 */
export function installSimSidebarRight(options: {
  sidebarRight: SidebarRightServiceLike
  sidebarRightTabs: SidebarRightTabsLike
  slots: {
    inject: (name: string, register: () => () => void) => () => void
    register: (descriptor: Record<string, unknown>, component: (props: Record<string, unknown>) => React.JSX.Element) => () => void
  }
  runtime: SimSidebarTabRuntimeOptions
  document?: Document
}): InstalledSimSidebarRight {
  const { sidebarRight, sidebarRightTabs, slots, runtime } = options
  const store = runtime.store
  const ownerDocument = options.document ?? (typeof document !== 'undefined' ? document : undefined)

  // Ensure the device-picker spinner keyframes exist even when the legacy panel host is suppressed.
  let styleEl: HTMLStyleElement | undefined
  if (ownerDocument !== undefined && ownerDocument.querySelector('style[data-dsh-ios-panel-keyframes="true"]') === null) {
    styleEl = ownerDocument.createElement('style')
    styleEl.dataset.dshIosPanelKeyframes = 'true'
    styleEl.textContent = SIM_DEVICE_PICKER_KEYFRAMES
    ownerDocument.head.append(styleEl)
  }

  const localeTitle = (): string => simCopy(runtime.getLocale()).simulator
  const disposers: Array<() => void> = []

  disposers.push(sidebarRightTabs.register({
    id: SIM_SIDEBAR_TAB_ID,
    kind: SIM_SIDEBAR_TAB_KIND,
    patterns: ['dsh-resource://ios-simulator/**'],
    priority: 'extension',
    keepMounted: true,
    canOpen: address => parseSimSidebarResourceAddress(address) !== undefined,
    title: address => {
      const parsed = parseSimSidebarResourceAddress(address)
      const src = parsed !== undefined ? resolveSimPanelSource(parsed.callId) : undefined
      const snap = store.getSnapshot()
      const chosenBlock = snap?.callId === parsed?.callId ? snap?.block : src?.block
      const meta = (chosenBlock !== undefined && 'meta' in chosenBlock ? chosenBlock.meta : undefined) as { device?: { name?: string } } | undefined
      return meta?.device?.name ? `${localeTitle()} · ${meta.device.name}` : localeTitle()
    },
  }))

  disposers.push(slots.inject('sidebar.right.pane.tab', () => slots.register(
    { name: 'sidebar.right.pane.tab', key: SIM_SIDEBAR_TAB_ID },
    tabProps => <SimSidebarTabBody {...tabProps} runtime={runtime} />,
  )))

  disposers.push(sidebarRightTabs.register({
    id: SIM_SIDEBAR_LAUNCHER_ID,
    kind: SIM_SIDEBAR_LAUNCHER_KIND,
    title: () => localeTitle(),
    guide: [{
      id: 'ios-simulator',
      order: 66,
      title: () => localeTitle(),
      description: () => (runtime.getLocale() === 'zh'
        ? '查看并与 iOS 模拟器或 USB 真机实时画面交互'
        : 'View and interact with live iOS Simulator or USB device streams'),
      icon: SimSidebarIcon,
    }],
  }))

  disposers.push(slots.inject('sidebar.right.pane.tab', () => slots.register(
    {
      name: 'sidebar.right.pane.tab',
      key: SIM_SIDEBAR_LAUNCHER_ID,
      inject: (sessionId: string) => ({ sessionId: typeof sessionId === 'string' ? sessionId : '' }),
    },
    tabProps => <SimSidebarLauncherBody {...tabProps} runtime={runtime} />,
  )))

  if (typeof sidebarRight.registerCloseHandler === 'function') {
    disposers.push(sidebarRight.registerCloseHandler(SIM_SIDEBAR_TAB_KIND, () => {
      store.close()
    }))
  }

  let lastOpenedKey: string | undefined
  const openInSidebar = (request: SimulatorPanelRequest): boolean => {
    const key = simulatorPanelRequestKey(request)
    lastOpenedKey = key
    store.open(request)
    try {
      sidebarRight.openResource(simSidebarResourceAddress(request.sessionId, request.callId))
      return true
    } catch {
      return false
    }
  }

  // Bridge direct `store.open(...)` calls (e.g. from the composer input-dock
  // status capsule) so they also reveal the native right-sidebar tab.
  const unsubscribeStore = store.subscribe(() => {
    const snap = store.getSnapshot()
    if (snap === undefined) {
      lastOpenedKey = undefined
      return
    }
    const key = simulatorPanelRequestKey(snap)
    if (key === lastOpenedKey) return
    lastOpenedKey = key
    try {
      sidebarRight.openResource(simSidebarResourceAddress(snap.sessionId, snap.callId))
    } catch {
      // ignore if no session is mounted on screen yet
    }
  })
  disposers.push(unsubscribeStore)

  let disposed = false
  return {
    open(request) {
      if (disposed) return false
      return openInSidebar(request)
    },
    openIfIdle(request) {
      if (disposed || store.getSnapshot() !== undefined) return false
      return openInSidebar(request)
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const dispose of disposers.reverse()) {
        try { dispose() } catch { /* best-effort */ }
      }
      styleEl?.remove()
      styleEl = undefined
    },
  }
}
