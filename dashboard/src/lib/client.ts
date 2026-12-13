import { api as liveApi } from "./api";
import { createDemoApi } from "../demo/demoApi";

// Select once per page load. A demo session has no fallback to the live API.
export const demoMode = new URLSearchParams(window.location.search).get("demo") === "true";
export const api = demoMode ? createDemoApi() : liveApi;
