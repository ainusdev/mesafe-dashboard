export const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN
export const BACKEND_URL  = import.meta.env.DEV
  ? import.meta.env.VITE_BACKEND_DEV_URL
  : import.meta.env.VITE_BACKEND_RELEASE_URL
