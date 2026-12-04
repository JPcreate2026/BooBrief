import type { WebContents } from 'electron';

/**
 * Device permission policy (Phase 2). Everything is denied except microphone-only `media`
 * requests from the app's own main frame, and only after the user consented in the app.
 * Camera, screen capture, notifications, geolocation, etc. stay denied.
 */
interface MediaDetails {
  mediaTypes?: string[];
  mediaType?: string;
  isMainFrame?: boolean;
}

/** Minimal shape of Electron's Session used here, so the policy can be unit tested. */
export interface PermissionSession {
  setPermissionRequestHandler(
    handler: (wc: WebContents, permission: string, callback: (granted: boolean) => void, details: any) => void,
  ): void;
  setPermissionCheckHandler(handler: (wc: WebContents | null, permission: string, origin: string, details: any) => boolean): void;
}

export interface MediaPolicy {
  setConsent(on: boolean): void;
  hasConsent(): boolean;
}

export function isAudioOnlyRequest(permission: string, details: MediaDetails | undefined): boolean {
  if (permission !== 'media' || details?.isMainFrame === false) return false;
  const types = details?.mediaTypes ?? (details?.mediaType ? [details.mediaType] : []);
  return types.length > 0 && types.every((t) => t === 'audio');
}

export function installMediaPolicy(ses: PermissionSession, isApp: (wc: WebContents | null) => boolean): MediaPolicy {
  let consent = false;
  const allowed = (wc: WebContents | null, permission: string, details: MediaDetails | undefined) =>
    consent && isApp(wc) && isAudioOnlyRequest(permission, details);
  ses.setPermissionRequestHandler((wc, permission, cb, details) => cb(allowed(wc, permission, details)));
  ses.setPermissionCheckHandler((wc, permission, _origin, details) => allowed(wc, permission, details));
  return {
    setConsent: (on) => {
      consent = on;
    },
    hasConsent: () => consent,
  };
}
