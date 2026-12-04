import { useEffect, useState } from "react";

export const ROUTES = ["dashboard", "library", "ranking", "results", "stats", "settings"];

const HASH_TO_ROUTE = {
  "": "dashboard",
  "/": "dashboard",
  "/library": "library",
  "/ranking": "ranking",
  "/ranking/results": "results",
  "/stats": "stats",
  "/settings": "settings",
};
export const ROUTE_TO_HASH = {
  dashboard: "#/",
  library: "#/library",
  ranking: "#/ranking",
  results: "#/ranking/results",
  stats: "#/stats",
  settings: "#/settings",
};

const parse = () => HASH_TO_ROUTE[window.location.hash.replace(/^#/, "")] || "dashboard";

export function useRoute() {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => {
      setRoute(parse());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

export const navigate = (route) => {
  window.location.hash = ROUTE_TO_HASH[route] || "#/";
};
