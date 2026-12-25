const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/web-DKJxAIzj.js","assets/index-DWU_bZWB.js","assets/index-Fvlly63Z.css"])))=>i.map(i=>d[i]);
import { Z as __vitePreload, et as registerPlugin, i as f } from "./index-DWU_bZWB.js";
// node_modules/@capacitor/geolocation/dist/esm/index.js
var Geolocation = registerPlugin("Geolocation", { web: () => __vitePreload(() => import("./web-DKJxAIzj.js").then((m) => new m.GeolocationWeb()), __vite__mapDeps([0,1,2])) });
f();
export { Geolocation };
