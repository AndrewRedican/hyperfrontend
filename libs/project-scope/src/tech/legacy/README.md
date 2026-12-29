# legacy

Detect which legacy frameworks a project still depends on, among AngularJS (1.x), Backbone, Ember and jQuery, each with a confidence score.

Each `<framework>Detector` follows the shared [`LegacyFrameworkDetector`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/legacy/#api-LegacyFrameworkDetector) contract; [`detectLegacyFrameworks`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/legacy/#api-detectLegacyFrameworks) runs them all and returns the aggregate `LegacyFrameworkDetection[]`. Useful for migration-planning tools that need to flag projects still depending on these frameworks before recommending modernization paths.
