const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/web-BmOXNbNX.js","assets/index-B6tXoQIh.js","assets/index-BHVlZptO.css"])))=>i.map(i=>d[i]);
import { a as __vitePreload, c as registerPlugin, i as f } from "./index-B6tXoQIh.js";
// node_modules/@capacitor/geolocation/dist/esm/index.js
var Geolocation = registerPlugin("Geolocation", { web: () => __vitePreload(() => import("./web-BmOXNbNX.js").then((m) => new m.GeolocationWeb()), __vite__mapDeps([0,1,2])) });
f();
export { Geolocation };
