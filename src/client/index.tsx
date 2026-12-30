/**
 * Browser presentation for the dsh-ios simulator tools.
 *
 * Registers `tool.call.toolview` slots for the four tools that emit visual
 * presentationMeta (`ios_sim_boot`, `ios_sim_screenshot`, `ios_sim_interact`,
 * `ios_sim_build_run`); `ios_sim_devices`/`ios_sim_shutdown` keep the default
 * generic card. Each registered view is wrapped in an error boundary so a
 * throwing slot component never takes down the conversation, and theme/locale
 * are synced through the host services exactly like dsh-openpencil.
 *
 * The simulator display lives ONLY in the persistent right-side panel: DSH
 * 0.1.5 declares no keyed per-tool details-column seat (`tool.details.toolview`
 * and `DetailsToolOwnerProps` were removed with the rc.6 runtime, and the
 * rightbar is a dockkit tab surface), so the plugin mounts its own page-owned
 * right panel host (openpencil's fallback-workbench mechanism) and opens it
 * when the user clicks a simulator tool row. The per-tool cards register on
 * the real 0.1.5 `tool.call.toolview` seat, and the row-click trigger is
 * always installed. Inline tool cards are compact one-line summaries
 * (title, device, badge, "open in sidebar" cue) with NO imagery.
 *
 * A stream-status capsule is registered in the `conversation.input.dock`
 * slot (openpencil's selection-chip seat): while the panel is closed and a
 * simulator stream is online it renders a small pill above the input box
 * that opens the panel for the streamed device.
 *
 * Nested Code Mode (PTC) calls never carry `presentationMeta` (the harness
 * projects it only for top-level calls). The cards and the panel instead
 * reconstruct the identical meta from the settled result's durable JSON text
 * via `sim-meta-hydrate.ts`; standard-mode sessions are untouched.
 */

import { useSyncExternalStore } from 'react'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-theme/client'
import { SimCardBoundary } from './card-boundary.js'
import { SimStreamCard, type SimCardOptions } from './sim-stream-card.js'
import { SimScreenshotCard } from './sim-screenshot-card.js'
import { SimBuildRunCard } from './sim-build-run-card.js'
import { SimRealStartCard } from './sim-real-start-card.js'
import { IOS_SIM_CARD_TOOLS, setHostWebSocketOpener, type SimWebSocketLike } from './protocol.js'
import { mountSimulatorPanelHost, simulatorPanelStore, type SimulatorPanelHost } from './sim-panel-host.js'
import {
  installSimSidebarRight,
  type InstalledSimSidebarRight,
  type SidebarRightServiceLike,
  type SidebarRightTabsLike,
} from './sim-sidebar-right.js'
import { installSimPanelRowTrigger, type SimulatorPanelSource } from './sim-panel-trigger.js'
import { SimStatusCapsule } from './sim-status-capsule.js'

// Re-exported so the dev-card-smoke script reuses the card's exact wire
// helpers (grant bodies, ws frame encoding) from the built bundle.
export * from './protocol.js'
export { SimCardBoundary } from './card-boundary.js'
export { SimStreamCard, simCardChrome, type SimCardOptions } from './sim-stream-card.js'
export { SimScreenshotCard } from './sim-screenshot-card.js'
export { SimBuildRunCard } from './sim-build-run-card.js'
export { SimRealStartCard } from './sim-real-start-card.js'
export { simCopy, formatBytes, type SimLocale } from './copy.js'
export { simResultSummaryOf, simResultTextOf, type SimResultSummary } from './sim-result.js'
export {
  hydrateSimMeta,
  resolveSimMeta,
  type ResolvedSimMeta,
  type SimMetaSource,
} from './sim-meta-hydrate.js'
export { useSimStream, SIM_SWITCH_SETTLE_INTERVAL_MS, SIM_SWITCH_SETTLE_ATTEMPTS, type SimSeededGrant, type SimStreamPhase, type SimStreamSession } from './sim-stream-session.js'
export {
  useSimRealSession,
  createSimRealControlRelay,
  SIM_REAL_DRAG_MOVE_SAMPLE_MS,
  SIM_REAL_READY_RECHECK_INTERVAL_MS,
  SIM_REAL_START_POLL_INTERVAL_MS,
  SIM_REAL_START_POLL_CAP_MS,
  SIM_REAL_START_TERMINAL_REASONS,
  type SimRealControlRelay,
  type SimRealSession,
  type SimRealSessionOptions,
  type SimRealSessionPhase,
} from './sim-real-session.js'
export { useSimScreenshot, type SimScreenshotPhase, type SimScreenshotSession } from './sim-screenshot-session.js'
export { SimLiveFrame, SimLiveFrameBody, type SimLiveFrameSessionState } from './sim-live-frame.js'
export {
  SimSelect,
  SimSelectMenu,
  SIM_SELECT_STYLES,
  SIM_SELECT_ACTIVE_BG,
  SIM_SELECT_HOVER_BG,
  SIM_SELECT_MARKER_COLORS,
  type SimSelectGroup,
  type SimSelectOption,
  type SimSelectProps,
} from './sim-select.js'
export {
  createSimDeviceSwitchController,
  simDeviceGroupsOf,
  simDeviceSelectGroupsOf,
  simRealDeviceUdidOf,
  REAL_DEVICE_VALUE_PREFIX,
  simRuntimeLabelOf,
  simSwitchedStreamMetaOf,
  SimDevicePicker,
  SimDevicePickerBody,
  SIM_DEVICE_PICKER_KEYFRAMES,
  SIM_DEVICE_PICKER_STYLES,
  type SimDeviceGroup,
  type SimDevicePickerBodyProps,
  type SimDevicePickerProps,
  type SimDeviceSwitchController,
  type SimDeviceSwitchControllerOptions,
} from './sim-device-picker.js'
export {
  SimLiveIndicator,
  SimRealDevicePanel,
  SimFollowIndicator,
  REAL_DEVICE_STYLES,
  SIM_FOLLOW_INDICATOR_STYLES,
  SimPhoneFrame,
  SimScreenshotFrame,
  SimScreenshotFrameBody,
  SimulatorDetailsPanel,
  SimulatorPanel,
  SimulatorPanelBody,
  simPanelFrameStyles,
  simToolNameOf,
  DEVICE_FRAME_STYLES,
  FRAMELESS_FRAME_STYLES,
  PANEL_LIVE_INDICATOR_STYLES,
  PANEL_STYLES,
  PHONE_BEZEL_STYLES,
  type SimPanelDisplayReport,
  type SimPanelMode,
} from './sim-panel.js'
export {
  SIM_FRAME_BEZEL_SHELL,
  SIM_FRAME_DEVICE_SHELL,
  SIM_FRAME_RADIUS_FALLBACK_PX,
  SIM_FRAME_SCREEN_RADIUS_RATIO,
  SIM_FRAME_SHELL_BORDER_PX,
  SIM_FRAME_STYLE_BEZEL,
  SIM_FRAME_STYLE_OPTIONS,
  simFrameStyleLabelOf,
  simFrameStyleOf,
  simPanelFrameBorderPxOf,
  simPanelFrameInsetOf,
  simPanelFrameRadiusFallbackOf,
  simPanelScreenBoxOf,
  simPanelScreenRadiusOf,
  simPanelScreenWidthOf,
  simPanelShellPadOf,
  simPanelShellRadiusOf,
  type SimFrameStyle,
} from './sim-frame-style.js'
export {
  SIM_DEVICE_MENU_ACTIONS,
  SIM_DEVICE_MENU_ICON_PATHS,
  SIM_DEVICE_MENU_REAL_ACTIONS,
  SIM_DEVICE_MENU_STYLES,
  SimDeviceMenu,
  simDeviceActionLabelOf,
  type SimDeviceMenuAction,
} from './sim-device-menu.js'
export {
  SIM_TOOLBAR_ACTION_IDS,
  SIM_TOOLBAR_ICON_PATHS,
  SIM_TOOLBAR_STYLES,
  SIM_TOOLBAR_TOOLTIP_DELAY_MS,
  simToolbarActionLabelOf,
  SimSizeQuickSegment,
  SimToolbarIcon,
  SimToolbarIconButton,
  SimToolbarTooltip,
  type SimToolbarActionId,
} from './sim-toolbar.js'
export {
  claimSimulatorPanelDock,
  IOS_SIM_PANEL_DOCK_ATTRIBUTE,
  type SimulatorPanelDockLease,
} from './sim-panel-dock.js'
export {
  clampSimulatorPanelWidth,
  createSimulatorPanelStore,
  mountSimulatorPanelHost,
  resizedSimulatorPanelWidth,
  simulatorPanelEffectiveWidth,
  simulatorPanelLandscapeTargetWidthOf,
  simulatorPanelOrientationIsLandscape,
  simulatorPanelRequestKey,
  simulatorPanelStore,
  simulatorPanelWidthBounds,
  simulatorPanelWidthStateInitial,
  simulatorPanelWidthStateNext,
  simSwitchedPanelRequestOf,
  SIMULATOR_PANEL_DEFAULT_WIDTH,
  SIMULATOR_PANEL_FULLSCREEN_BREAKPOINT,
  SIMULATOR_PANEL_LANDSCAPE_HEIGHT_PX,
  SIMULATOR_PANEL_LEFT_CLEARANCE,
  SIMULATOR_PANEL_MAX_WIDTH,
  SIMULATOR_PANEL_MIN_WIDTH,
  type SimulatorPanelHost,
  type SimulatorPanelRequest,
  type SimulatorPanelStore,
  type SimulatorPanelWidthAction,
  type SimulatorPanelWidthBounds,
  type SimulatorPanelWidthState,
} from './sim-panel-host.js'
export {
  installSimPanelRowTrigger,
  registerSimPanelSource,
  resolveSimPanelSource,
  hasSimPanelSourceForSession,
  simPanelClickIsInteractive,
  simPanelClickRowCallIdOf,
  simPanelSourcesSnapshot,
  simPanelSourcesVersion,
  subscribeSimPanelSources,
  useSimPanelSource,
  SIM_PANEL_INTERACTIVE_SELECTOR,
  type SimulatorPanelSource,
} from './sim-panel-trigger.js'
export {
  SIM_PANEL_AUTO_OPEN_TOOLS,
  forgetSimPanelAutoOpenCall,
  rememberSimPanelAutoOpenCall,
  simPanelAutoOpenActivatedAt,
  simPanelAutoOpenKey,
  simPanelAutoOpenShouldOpen,
  takeSimPanelAutoOpenCall,
  type SimPanelAutoOpenDecision,
} from './sim-panel-auto-open.js'
export {
  SIM_PANEL_FOLLOW_DEBOUNCE_MS,
  simFollowNewestCandidateOf,
  simFollowStateInitial,
  simFollowStateNext,
  simFollowTargetOf,
  type SimFollowAction,
  type SimFollowCandidate,
  type SimFollowDecision,
  type SimFollowPending,
  type SimFollowState,
  type SimFollowTarget,
} from './sim-panel-follow.js'
export {
  SIM_PANEL_DEVICE_SCALE,
  SIM_PANEL_FALLBACK_LOGICAL_WIDTH,
  SIM_PANEL_FALLBACK_LOGICAL_HEIGHT,
  SIM_PANEL_PERCENT_OPTIONS,
  SIM_PANEL_PRESET_OPTIONS,
  SIM_PANEL_QUICK_SIZE_OPTIONS,
  SIM_PANEL_SIZE_MODE_FIT,
  SIM_PANEL_SIZE_OPTIONS,
  simDeviceLogicalWidthOf,
  simPanelDisplayLogicalWidthOf,
  simPanelFrameBaseSizeOf,
  simPanelFrameLayoutOf,
  simPanelFrameWidthOf,
  simPanelSizeModeIdOf,
  simPanelSizeModeOf,
  simPanelSnapPxOf,
  type SimPanelPresetOption,
  type SimPanelQuickSizeOption,
  type SimPanelSizeMode,
  type SimPanelSizeOption,
} from './sim-panel-size.js'
export {
  SIM_DISPLAY_ORIENTATIONS,
  simDisplayOrientationIdOf,
  simFramebufferPointOf,
  simOrientationLayoutOf,
  type SimDisplayOrientation,
  type SimOrientationLayout,
} from './sim-orientation.js'
export {
  createSimCaptureController,
  useSimCapture,
  SIM_CAPTURE_CONFIRM_MS,
  type SimCaptureController,
  type SimCaptureControllerOptions,
  type SimCapturePhase,
  type SimCaptureSession,
  type SimCaptureTimers,
} from './sim-panel-capture.js'
export {
  SimStatusCapsule,
  SimStatusCapsuleBody,
  createSimStatusPoller,
  SIM_STATUS_POLL_MS,
  SIM_STATUS_REFRESH_DEBOUNCE_MS,
  fetchSimStreamStatus,
  simStreamStatusRequestOf,
  type SimStatusCapsuleBodyProps,
  type SimStatusCapsuleProps,
  type SimStatusFetcher,
  type SimStatusPollTimers,
} from './sim-status-capsule.js'
export {
  SIM_SIDEBAR_RESOURCE_PREFIX,
  SIM_SIDEBAR_TAB_ID,
  SIM_SIDEBAR_TAB_KIND,
  SIM_SIDEBAR_LAUNCHER_ID,
  SIM_SIDEBAR_LAUNCHER_KIND,
  simSidebarResourceAddress,
  parseSimSidebarResourceAddress,
  SimSidebarIcon,
  SimSidebarTabBody,
  SimSidebarLauncherBody,
  installSimSidebarRight,
  type SidebarRightServiceLike,
  type SidebarRightTabsLike,
  type SimSidebarTabRuntimeOptions,
  type InstalledSimSidebarRight,
} from './sim-sidebar-right.js'
export type { CompatibleToolDetailsViewProps } from './details-compat.js'

/** Required client services. */
export const inject = ['slots', 'theme', 'locale']

type SimCardComponent = (props: ToolCallViewProps & SimCardOptions) => React.JSX.Element

function subscribeThemeOf(ctx: ClientContext): (notify: () => void) => (() => boolean) {
  return notify => ctx.on('theme/change', notify)
}

function getColorSchemeOf(ctx: ClientContext): () => 'light' | 'dark' {
  return () => ctx.theme.getTheme().active.colorScheme
}

function subscribeLocaleOf(ctx: ClientContext): (notify: () => void) => (() => boolean) {
  return notify => ctx.on('locale/change', notify)
}

function getLocaleOf(ctx: ClientContext): () => string {
  return () => ctx.locale.getLocale().active
}

function hostSyncedCard(
  ctx: ClientContext,
  Card: SimCardComponent,
  autoOpen?: (source: SimulatorPanelSource) => void,
): (props: ToolCallViewProps) => React.JSX.Element {
  const subscribeTheme = subscribeThemeOf(ctx)
  const getColorScheme = getColorSchemeOf(ctx)
  const subscribeLocale = subscribeLocaleOf(ctx)
  const getLocale = getLocaleOf(ctx)

  const HostSyncedCard = (props: ToolCallViewProps): React.JSX.Element => {
    const colorScheme = useSyncExternalStore(subscribeTheme, getColorScheme, getColorScheme)
    const locale = useSyncExternalStore(subscribeLocale, getLocale, getLocale)
    return (
      <SimCardBoundary>
        <Card {...props} colorScheme={colorScheme} locale={locale} autoOpen={autoOpen} />
      </SimCardBoundary>
    )
  }
  return HostSyncedCard
}

/** Register one `tool.call.toolview` slot per tool name (openpencil shape). */
function registerCard(
  ctx: ClientContext,
  toolName: string,
  Card: SimCardComponent,
  autoOpen?: (source: SimulatorPanelSource) => void,
): void {
  ctx.slots.inject('tool.call.toolview', () => ctx.slots.register(
    { name: 'tool.call.toolview', key: toolName },
    hostSyncedCard(ctx, Card, autoOpen),
  ))
}

/** Cross-version minimum for the session-scoped input-dock seat. */
interface CompatibleInputDockProps {
  sessionId: string
}

function hostSyncedStatusCapsule(
  ctx: ClientContext,
): (props: CompatibleInputDockProps) => React.JSX.Element {
  const subscribeLocale = subscribeLocaleOf(ctx)
  const getLocale = getLocaleOf(ctx)
  const HostSyncedStatusCapsule = (props: CompatibleInputDockProps): React.JSX.Element => {
    const locale = useSyncExternalStore(subscribeLocale, getLocale, getLocale)
    // The dock seat is session-scoped: the framework-resolved sessionId is
    // the capsule's gate — it renders/polls only while THIS session has
    // simulator sources registered (see sim-status-capsule.tsx).
    return <SimStatusCapsule locale={locale === 'zh' ? 'zh' : 'en'} sessionId={String(props.sessionId)} />
  }
  return HostSyncedStatusCapsule
}

/** Register canonical views plus the resident simulator panel surfaces. */
export function apply(ctx: ClientContext): void {
  // Dual-mode right panel:
  // - On DSH 0.4+ (when `sidebarRight` + `sidebarRightTabs` are present), the
  //   simulator renders inside the native Dockkit right sidebar as a resource
  //   tab + `+` guide launcher and the legacy fixed overlay host is suppressed.
  // - On DSH < 0.4, the page-owned fixed right panel host mounts as fallback.
  let panelHost: SimulatorPanelHost | undefined
  let nativeSidebar: InstalledSimSidebarRight | undefined
  let rowTriggerDispose: (() => void) | undefined

  const openSource = (source: SimulatorPanelSource): boolean => {
    if (nativeSidebar !== undefined) return nativeSidebar.open(source)
    return panelHost?.open(source) ?? false
  }

  // Auto-open: a settled START verb opens the panel once. openIfIdle (not
  // open) so a settle never replaces an already-open panel.
  const autoOpenSource = (source: SimulatorPanelSource): void => {
    if (nativeSidebar !== undefined) {
      nativeSidebar.openIfIdle(source)
      return
    }
    panelHost?.openIfIdle(source)
  }

  const ensureFallbackPanelHost = (): void => {
    if (typeof document === 'undefined' || nativeSidebar !== undefined || panelHost !== undefined) return
    panelHost = mountSimulatorPanelHost({
      subscribeTheme: subscribeThemeOf(ctx),
      getColorScheme: getColorSchemeOf(ctx),
      subscribeLocale: subscribeLocaleOf(ctx),
      getLocale: getLocaleOf(ctx),
    })
  }

  const disposeFallbackPanelHost = (): void => {
    panelHost?.dispose()
    panelHost = undefined
  }

  registerCard(ctx, IOS_SIM_CARD_TOOLS.boot, SimStreamCard, autoOpenSource)
  registerCard(ctx, IOS_SIM_CARD_TOOLS.screenshot, SimScreenshotCard)
  registerCard(ctx, IOS_SIM_CARD_TOOLS.interact, SimScreenshotCard)
  registerCard(ctx, IOS_SIM_CARD_TOOLS.buildRun, SimBuildRunCard)
  registerCard(ctx, IOS_SIM_CARD_TOOLS.realStart, SimRealStartCard, autoOpenSource)

  // Stream-status capsule in the composer input dock (openpencil's
  // selection-chip seat, same `ctx.slots.inject` guard and entry shape):
  // a small pill above the input box while a stream is online and the panel
  // is closed. Clicking it opens the panel for the streamed device.
  ctx.slots.inject('conversation.input.dock', () => ctx.slots.register(
    { name: 'conversation.input.dock', id: 'dsh-ios-status', order: 40 },
    hostSyncedStatusCapsule(ctx),
  ))

  // Optional DSH client connection carrier: on DSH Desktop (`dsh-app://app/`),
  // `connection.openWebSocket` resolves relative upgrade paths against the
  // loopback Host's `streamBaseUrl` using the authenticated Desktop WebSocket.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], connectionCtx => connectionCtx.effect(() => {
      const connection = (connectionCtx as { connection?: { openWebSocket?: (path: string) => unknown } }).connection
      if (typeof connection?.openWebSocket !== 'function') return () => {}
      return setHostWebSocketOpener(path => connection.openWebSocket!(path) as SimWebSocketLike)
    }, 'dsh-ios: host WebSocket carrier'))

    // Optional DSH 0.4 native right-sidebar integration (`sidebarRight` +
    // `sidebarRightTabs`). Activates automatically on DSH 0.4+ and suppresses
    // the legacy page-owned panel host so only one simulator surface mounts.
    ctx.inject(['sidebarRight', 'sidebarRightTabs'], sidebarCtx => sidebarCtx.effect(() => {
      const scoped = sidebarCtx as unknown as {
        sidebarRight?: SidebarRightServiceLike
        sidebarRightTabs?: SidebarRightTabsLike
      }
      if (scoped.sidebarRight === undefined || scoped.sidebarRightTabs === undefined) return () => {}
      disposeFallbackPanelHost()
      const installed = installSimSidebarRight({
        sidebarRight: scoped.sidebarRight,
        sidebarRightTabs: scoped.sidebarRightTabs,
        slots: ctx.slots as unknown as {
          inject: (name: string, register: () => () => void) => () => void
          register: (descriptor: Record<string, unknown>, component: (props: Record<string, unknown>) => React.JSX.Element) => () => void
        },
        runtime: {
          store: simulatorPanelStore(),
          subscribeTheme: subscribeThemeOf(ctx),
          getColorScheme: getColorSchemeOf(ctx),
          subscribeLocale: subscribeLocaleOf(ctx),
          getLocale: getLocaleOf(ctx),
        },
      })
      nativeSidebar = installed
      return () => {
        if (nativeSidebar === installed) nativeSidebar = undefined
        installed.dispose()
        ensureFallbackPanelHost()
      }
    }, 'dsh-ios: native sidebar-right tabs'))
  }

  if (typeof document !== 'undefined') {
    ctx.effect(() => {
      ensureFallbackPanelHost()
      rowTriggerDispose = installSimPanelRowTrigger(document, openSource)
      return () => {
        rowTriggerDispose?.()
        rowTriggerDispose = undefined
        disposeFallbackPanelHost()
      }
    }, 'dsh-ios: simulator panel host')
  }
}
