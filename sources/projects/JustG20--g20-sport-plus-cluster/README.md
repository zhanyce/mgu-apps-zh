# M340i Track for iDrive 7

This app is based on [Bimmer Lab Cluster Themes 0.19.11](https://github.com/bimmer-lab/apps/tree/bfecc14) and uses its rendering engine. The M340i Track tile has twin tachometers, live fuel and oil-temperature dials, and a clear bottom strip. Defaults are a left G-meter and right tire panel. Use Track left panel and Track right panel in Settings to pick G-meter, tires, engine temperatures, music, or Off. The app has its own Store ID and starts with its overlay off.

## Install from MGU Store

1. Put this folder's contents at the root of a new public GitHub repository, such as `JustG20/m340i-track-store`. Keep `mgu-repo.json` and `apps/` at the repository root.
2. With iDrive online, open MGU Store → Settings → Add source and enter the actual `owner/repository`. Install **M340i Track**. The head unit builds the app from the source.
3. While parked, select BMW's own cluster in the original Bimmer Lab app if it is active. In **M340i Track**, select the **M340i Track** tile with **Change with the drive mode** off. Keep only one full-cluster theme active.
4. Check rendering and BMW indicators while parked. The package was tested off-car. If the cluster flickers, a factory indicator disappears, or a warning appears, return to BMW's own display.

To undo the installation, remove **M340i Track** from MGU Store. Use your original Bimmer Lab app as before.

The source excludes the BMW SDK and bench-built packages. See LICENSE and the retained upstream app documentation for attribution.
