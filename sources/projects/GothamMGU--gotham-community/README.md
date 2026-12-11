# Gotham Cluster

A Batman-inspired theme for the BMW iDrive 7 instrument cluster, built from
[Bimmer Lab's MIT-licensed Cluster Themes](https://github.com/bimmer-lab/apps).
It shows speed, a segmented RPM bar, fuel, oil temperature and coolant
temperature with a black background, amber accents and an original bat mark.

## Setup

The project uses the MGU Store source build format and the existing
`cluster-render` service. Install Cluster Render from `robertnisipeanu/idrive-apps`
first. Once this source is published, add `GothamMGU/gotham-community` in
MGU Store → Settings → Add source. Open Gotham Cluster while parked and select
Gotham. Select BMW cluster to release the overlay. The default is BMW cluster,
with automatic startup and simulated data disabled.

The app reads display signals only. This build has not been tested on a real
head unit. Keep BMW's stock cluster as the reference for warnings.

## Local bench

Run `node bench/server.js gotham_cluster` and open `http://localhost:8078`.
The bench builds a simulator package with a stub SDK. The Store supplies the
real SDK on the car. Never distribute the bench package.

See LICENSE and apps/gotham_cluster/NOTICE for upstream credits.
