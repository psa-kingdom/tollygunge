"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import {
  autoUpdate,
  flip,
  FloatingFocusManager,
  FloatingPortal,
  offset,
  safePolygon,
  shift,
  useDismiss,
  useFloating,
  useFocus,
  useHover,
  useInteractions,
  useRole,
} from "@floating-ui/react";
import { usePathname, useSearchParams } from "next/navigation";
import { CopyValue, StatusBadge } from "./portal-values";
import { PortalIcon } from "./portal-icon";
import styles from "./portal-interactions.module.css";
export type ProfileSummary = {
  name: string;
  email?: string;
  phone?: string;
  number?: string;
  organization?: string;
  emailVerified?: boolean | null;
  profileVerified?: boolean;
  membershipStatus?: string | null;
};
export function ProfilePreview({
  profile,
  onPin,
  disabled = false,
  selected = false,
}: {
  profile: ProfileSummary;
  onPin: (trigger: HTMLButtonElement) => void;
  disabled?: boolean;
  selected?: boolean;
}) {
  const pathname = usePathname(),
    query = useSearchParams();
  const previewKey = pathname + "?" + query + ":" + profile.name;
  const [opening, setOpening] = useState({ key: "", open: false });
  const dismissedFocus = useRef(false);
  const open = opening.open && opening.key === previewKey;
  const setOpen = (value: boolean) =>
    setOpening({ key: previewKey, open: value });
  const { refs, floatingStyles, context } = useFloating({
    open: open && !disabled,
    onOpenChange: (value, _event, reason) => {
      if (value && reason === "focus" && dismissedFocus.current) return;
      setOpen(value);
    },
    placement: "right-start",
    strategy: "fixed",
    middleware: [
      offset(8),
      flip({ fallbackPlacements: ["left-start", "bottom-start", "top-start"] }),
      shift({ padding: 12, crossAxis: true }),
    ],
    whileElementsMounted: autoUpdate,
  });
  const { setReference, setFloating, reference } = refs;
  const hover = useHover(context, {
    enabled: !disabled,
    delay: { open: 180, close: 100 },
    handleClose: safePolygon({ buffer: 6 }),
    mouseOnly: true,
  });
  const focus = useFocus(context, { enabled: !disabled });
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: "dialog" });
  const { getReferenceProps, getFloatingProps } = useInteractions([
    hover,
    focus,
    dismiss,
    role,
  ]);
  const initials = profile.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("");
  return (
    <>
      <button
        type="button"
        ref={setReference}
        className="link-button member-record-button"
        onBlurCapture={() => { dismissedFocus.current = false; }}
        {...getReferenceProps({
          onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
            setOpen(false);
            onPin(event.currentTarget);
          },
          "aria-label": `Open ${profile.name} details`,
          "aria-pressed": selected,
        })}
      >
        <span className="member-record-avatar" aria-hidden="true">
          {initials}
        </span>
        <strong>{profile.name}</strong>

      </button>
      {open && !disabled && (
        <FloatingPortal>
          <FloatingFocusManager
            context={context}
            modal={false}
            initialFocus={-1}
            returnFocus={false}
          >
            <div
              ref={setFloating}
              style={floatingStyles}
              className={styles.quickCard}
              {...getFloatingProps()}
              aria-label={`${profile.name} quick preview`}
            >
              <div className={styles.previewHeading}>
                <span className="member-record-avatar" aria-hidden="true">
                  {initials}
                </span>
                <strong>{profile.name}</strong>
                <button
                  type="button"
                  aria-label="Close quick preview"
                  onClick={() => {
                    dismissedFocus.current = true;
                    setOpen(false);
                    (reference.current as HTMLElement)?.focus();
                  }}
                >
                  ×
                </button>
              </div>
              {profile.organization && <p>{profile.organization}</p>}
              {profile.email && <CopyValue value={profile.email} />}
              {profile.phone && <CopyValue value={profile.phone} />}
              {profile.number && (
                <CopyValue value={profile.number} label="membership number" />
              )}
              <div className={styles.badges}>
                {profile.emailVerified != null && (
                  <StatusBadge
                    tone={profile.emailVerified ? "success" : "pending"}
                  >
                    {profile.emailVerified
                      ? "Email verified"
                      : "Email unverified"}
                  </StatusBadge>
                )}
                {profile.profileVerified != null && (
                  <StatusBadge
                    tone={profile.profileVerified ? "success" : "pending"}
                  >
                    {profile.profileVerified
                      ? "Profile verified"
                      : "Profile unverified"}
                  </StatusBadge>
                )}
                {profile.membershipStatus && (
                  <StatusBadge
                    tone={
                      profile.membershipStatus === "active"
                        ? "active"
                        : "neutral"
                    }
                  >
                    Membership: {profile.membershipStatus}
                  </StatusBadge>
                )}
              </div>
              <button
                className="button"
                type="button"
                onClick={() => {
                  setOpen(false);
                  onPin(reference.current as HTMLButtonElement);
                }}
              >
                Open full details
              </button>
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </>
  );
}

/** Non-modal beside the table on desktop; native focus-trapped sheet on small screens. */
export function ProfileInspector({
  children,
  label,
  onClose,
  returnFocus,
  modal = false,
  closeDisabled = false,
  barLabel = "Profile details",
}: {
  children: React.ReactNode;
  label: string;
  onClose: () => void;
  returnFocus?: RefObject<HTMLElement | null>;
  modal?: boolean;
  closeDisabled?: boolean;
  barLabel?: string;
}) {
  const [maximized, setMaximized] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const first = useRef<HTMLElement | null>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    first.current = document.activeElement as HTMLElement;
    const originalTrigger = returnFocus?.current ?? first.current;
    const media = matchMedia("(min-width: 1280px)");
    const sync = () => {
      const surface = dialog.current;
      if (!surface) return;
      const focused = document.activeElement instanceof HTMLElement && surface.contains(document.activeElement) ? document.activeElement : null;
      const scrollTop = surface.scrollTop;
      if (media.matches && !modal) {
        surface.close();
        surface.setAttribute("open", "");
      } else {
        surface.close();
        surface.showModal();
      }
      (focused ?? surface.querySelector<HTMLElement>("h2,h3") ?? surface.querySelector<HTMLElement>("button"))?.focus({preventScroll:true});
      surface.scrollTop = scrollTop;
    };
    sync();
    media.addEventListener("change", sync);
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        const surface = dialog.current;
        const modal = Array.from(document.querySelectorAll<HTMLDialogElement>("dialog:modal")).at(-1);
        if (!surface || modal && modal !== surface) return;
        // Header popovers and nested guards dismiss before the pinned record.
        const otherSurface = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"],[role="alertdialog"]')).some(other => other !== surface && other.getClientRects().length > 0);
        if (otherSurface) return;
        event.preventDefault();
        close.current();
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      media.removeEventListener("change", sync);
      document.removeEventListener("keydown", key);
      if (originalTrigger?.isConnected) originalTrigger.focus();
    };
  }, [returnFocus, modal]);
  return (
    <dialog
      ref={dialog}
      data-modal={modal || undefined}
      className={`${styles.inspector} ${modal ? styles.modalInspector : ""} ${modal && maximized ? styles.maximizedInspector : ""} portal-inspector`}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        if (event.target !== event.currentTarget) return;
        if (dialog.current?.querySelector('[role="alertdialog"]')) return;
        onClose();
      }}
    >
      <div className={styles.inspectorBar}>
        <span>{barLabel}</span>
        <div className={styles.inspectorActions}>
          {modal && <button type="button" className={styles.inspectorClose} aria-label={maximized ? "Restore size" : "Maximize"} title={maximized ? "Restore size" : "Maximize"} onClick={() => setMaximized(value => !value)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              {maximized ? <path d="M9 4v5H4m11-5v5h5M4 15h5v5m11-5h-5v5" /> : <path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5" />}
            </svg>
          </button>}
          <button type="button" className={styles.inspectorClose} onClick={onClose} disabled={closeDisabled} aria-label="Close details">
            <PortalIcon name="close" />
          </button>
        </div>
      </div>
      {children}
    </dialog>
  );
}
