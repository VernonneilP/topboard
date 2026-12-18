/** True in the web app (`vite build --mode web`) and the phone sample (`--mode demo`), false in the TopBoard desktop app. */
export const WEB = import.meta.env.MODE === "web" || import.meta.env.MODE === "demo";
/** The shareable phone sample: no sync, no sign-in, drawn stand-ins instead of your photos. */
export const DEMO = import.meta.env.MODE === "demo";
