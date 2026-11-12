import { cache } from "react";

/**
 * "Now" for the current request. Server components render once per request,
 * so one stable timestamp keeps every comparison on a page consistent (and
 * keeps the React Compiler's purity rule happy).
 */
export const requestNow = cache(() => Date.now());
