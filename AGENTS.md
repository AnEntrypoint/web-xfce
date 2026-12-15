# web-xfce

A buildless web desktop that hosts thebird, Freddie, gm-lib and Birdman, with an X protocol bridge for native apps.

## Design constraint

Buildless to iterate, built to distribute: source runs as written under plain `node` or the browser (no transpile, bundle or generate step between an edit and a run), while every distributed artifact (Pages site, package, binary) is produced by a separate CI build that bundles, tree-shakes, minifies and precompresses it, and no checkout ever needs that build to run. Vendored bundles under `web/vendor/` are the output of the owning repository's build and are not edited here.

## Performance

The Freddie window's click-to-usable time is measured on the built site with `scripts/perf/` and recorded in [docs/performance.md](docs/performance.md). A change to the build, the Freddie tunnel or the desktop's startup keeps only what that harness shows helping; a plausible preload, bundle split or service worker that measured worse stays out.
