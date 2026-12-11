# Hazway Cluster

<img src="icon.png" width="72" align="left" alt="Hazway Cluster icon">

An original instrument cluster in black, white and Portimao Blue, with the Hazway logo in the middle. Open **Hazway Cluster** from the apps menu on the center screen, and with the car parked pick **Hazway** on the Themes page.

<p align="center"><img src="../../docs/images/hazway.png" width="900" alt="The Hazway cluster"></p>

Layout: `hud/layouts/hazway.json`. The whole backdrop is one `hzdash` effect layer (`shared/shaders.js`): `vp` [vanishing x, y, road bottom y, half width], `roadTop`, `rev` [x0, x1, base y, tallest px] with `segments`, `gap`, `minH`, `slant`, `spd` [x0, x1, y], `fuelBar` / `oilBar` [x, top y, bottom y], `emblem` [x, y, height], `colA` / `colD` (Portimao Blue, bright and deep, RGB 0 to 1), and the map `hole`. Everything else is text widgets in the Outfit `h_*` fonts. See the repository README for installing and the first drive checklist.
