import { ViewTransition, type ReactNode } from "react";

/** Navigation types for Link `transitionTypes` / router.push: forward slides left, back slides right (globals.css). */
export const FORWARD = ["nav-forward"];
export const BACK = ["nav-back"];

const slide = { "nav-forward": "nav-forward", "nav-back": "nav-back", default: "none" };

/**
 * Wraps every page (root layout) so typed navigations slide the content; untyped ones (redirects, browser back,
 * refreshes) swap instantly. It animates as an update, not enter/exit: with cacheComponents the router hides the old
 * page in an <Activity> instead of unmounting it, so per-page enter/exit never fire.
 */
export default function PageTransition({ children }: { children: ReactNode }) {
  // The div takes React's generated transition name, so named children (header, step rail) keep their own and stay put.
  return <ViewTransition update={slide} default="none"><div>{children}</div></ViewTransition>;
}
