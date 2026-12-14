# TypeScript code intelligence POC

Run the OpenChamber fork from this branch. In Settings → Extensions → Add, install this directory and approve the service and project file access. Enable only one code-intelligence extension. Open a trusted TypeScript project with a TypeScript package exposing the JavaScript LanguageService API (for example TypeScript 5.x) installed in its node_modules, then Ctrl/Cmd-click an imported function call or press F12 in the source editor. The provider uses the project's TypeScript LanguageService and the current editor buffer; it does not use VS Code.

This prototype only supports definition requests. A fresh language service is created per request, so large projects may be slow. The host opens only one valid target within the active checkout; zero or multiple targets are reported, not guessed. The provider service executes with the user's privileges and loads the project's TypeScript dependency. It makes no network requests of its own. Do not install it for untrusted projects.

This example is intentionally outside Bun's workspace glob, so installing the extension does not alter OpenChamber's lockfile. To test the provider independently, run `POC_TYPESCRIPT_PACKAGE=/absolute/path/to/node_modules/typescript node --test service/definition.test.js` from this folder.

Disable the extension to restore the previous editor behavior. Existing relative import clicks remain unchanged. The feature is unavailable in enterprise mode and the initial editor integration excludes draft-space and satellite paths.
