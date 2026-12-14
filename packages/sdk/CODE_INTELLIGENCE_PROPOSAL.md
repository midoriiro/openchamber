# Code intelligence provider — exploration

Status: draft design for this fork. No SDK role, runtime route, setting or editor feature is implemented by this document.

## Goal

Navigate from a symbol in the built-in source editor to its definition in another file. Show semantic information on hover as a second small step. Keep the existing CodeMirror editor, file tabs and file-saving behavior. An installed extension supplies the answer; the host owns navigation and rendering.

The provider can use a compiler API, an index or a language server. OpenChamber core does not install or launch language servers and does not depend on an LSP library. An extension may run a local service or connect to a separately configured service; VS Code is not required.

## Existing extension boundary

- [GUEST_SERVICES.md](GUEST_SERVICES.md) documents `contributes.service.provides` and the existing service lifecycle, grants and loopback transport.
- [manifest.ts](src/manifest.ts) defines the supported provider roles. The proposed role is `code-intelligence`.
- [service-providers.ts](src/service-providers.ts) and [service-provider-schemas.ts](src/service-provider-schemas.ts) are the precedent for provider requests and host-side response validation.
- [Browser provider](../web/server/lib/browser-control/provider.ts) demonstrates routing to an approved extension service with a bounded request, without loading extension code into the renderer.
- [Runtime API contract](../ui/src/lib/api/DOCUMENTATION.md) requires the shared UI to use runtime adapters and treat missing operations as unsupported.
- [File editor extensions](../ui/src/components/views/files/view/useFileEditorExtensions.tsx) assemble the CodeMirror source-editor extensions and already open resolved relative imports. The provider should use the existing file navigation and tab ownership, not replace the editor.

## Proposed v1 contract

An extension would advertise the role in `contributes.service.provides`. A separate contribution describes its supported language IDs and methods. Both are proposed manifest fields, not accepted by current OpenChamber.

```json
{
  "contributes": {
    "service": {
      "provides": ["code-intelligence"]
    },
    "codeIntelligence": {
      "languages": ["rust", "typescript", "typescriptreact"],
      "methods": ["definition", "hover"]
    }
  }
}
```

This fragment is illustrative; it omits the service entry and other required manifest fields. The host should validate the role and contribution together, including nonempty language and method lists. The user selects a provider explicitly; installing an extension does not enable automatic transfer of editor contents.

The first executable slice only needs `definition`. The shape below deliberately uses a snapshot per request. A provider can keep an internal workspace or LSP session, but the SDK does not expose a language-server session in v1.

```ts
type CodePosition = { line: number; character: number };
type CodeRange = { start: CodePosition; end: CodePosition };
type CodeLocation = { path: string; range: CodeRange };

type CodeIntelligenceRequest = {
  v: 1;
  requestId: string;
  method: 'definition';
  context: {
    directory: string;
    document: {
      path: string;
      languageId: string;
      version: string;
      text: string;
    };
    position: CodePosition;
  };
};

type CodeIntelligenceResult =
  | { requestId: string; ok: true; data: { locations: CodeLocation[] } }
  | { requestId: string; ok: false; error: { code: string; message: string } };
```

Example service request:

```json
{
  "v": 1,
  "requestId": "definition-1",
  "method": "definition",
  "context": {
    "directory": "/worktrees/demo",
    "document": {
      "path": "src/main.ts",
      "languageId": "typescript",
      "version": "view-1:7",
      "text": "import { run } from './run';\nrun();\n"
    },
    "position": { "line": 1, "character": 1 }
  }
}
```

Example successful response:

```json
{
  "requestId": "definition-1",
  "ok": true,
  "data": {
    "locations": [
      {
        "path": "src/run.ts",
        "range": {
          "start": { "line": 0, "character": 16 },
          "end": { "line": 0, "character": 19 }
        }
      }
    ]
  }
}
```

### Invariants

- The host derives the active runtime, actual project/worktree directory and document identity. It never trusts a guest to choose the calling workspace. Source and target paths are relative to that directory, with canonical containment checked on the server, including symlinks. V1 intentionally excludes targets outside the trusted workspace, including external dependencies.
- Positions are zero-based UTF-16 code units within each line; range ends are exclusive. Convert to the existing editor navigation coordinates at the UI boundary. Validate integer bounds, ordered ranges, and the source position against the supplied snapshot. A target that cannot be read or whose location is invalid must not open at a guessed position.
- The snapshot is the editor buffer, including unsaved edits; sending disk contents would give incorrect positions. The host must ask for explicit permission to share this buffer with the selected provider. Bound the text, answer size, number of locations and timeout. No buffer content in logs. Do not send code in enterprise mode or an isolated space until an approved server-side boundary is implemented and tested.
- Match the response to its request ID and the captured runtime, worktree, provider and document version. Discard a result after a relevant edit, tab change, runtime change, provider disablement or unmount. Bound concurrent requests and ignore cancelled responses.
- An empty locations array means the provider resolved no definition. Missing provider, unavailable service, cancellation, timeout, malformed response and permission refusal are separate outcomes, never synthetic empty success.
- One location opens through existing file navigation; several locations require a choice. No provider leaves current import links and symbol navigation unchanged. No writes or code actions in v1.
- The provider service uses the existing approved service boundary; it is not sandboxed. An external endpoint is configured by the extension and must not silently forward buffers to another machine. Network egress needs explicit opt-in and server-side policy. No unauthenticated public listener or arbitrary renderer access is introduced.

## Implementation slices

1. **SDK contract and validation.** Introduce the role and definition wire types, strict manifest/request/result parsing, bounds and tests. Export from the existing SDK entry points. No LSP dependency. Confirm the provider routing and permissions before exposing the role as usable; otherwise keep the contract internal while iterating.
2. **Definition vertical slice.** Add a server-side provider router following the existing browser provider pattern and an optional RuntimeAPIs operation. Wire a CodeMirror command to the native file navigation. Prove it against a small deterministic extension fixture, including an unsaved buffer and the absence of a provider. The fixture should use the real extension service transport.
3. **Hover.** Add a separately advertised method and plain-text or sanitized Markdown rendering. Keep hover requests cancellable and scoped to the current snapshot.
4. **External LSP extension.** Develop one language-independent extension separately, with per-language server configuration. Start with one real server to validate the wire and add Rust, C++ and Java only after exercising their servers. Document process lifecycle, URI mapping and position encoding inside the extension.
5. **Hints, references and diagnostics.** Extend the contract only when the editor interaction and service lifecycle are understood. Diagnostics may require push events or polling; do not make a definition-only provider implement them.

No public upstream submission or merge is part of this exploration.

## Acceptance checks for the first executable slice

- With no extension enabled, the editor behaves as before and no provider is contacted.
- With a fixture installed and explicitly selected, invoking definition on an imported symbol opens the target file at the expected range.
- An unsaved change is sent in the snapshot; a response for an older version cannot navigate the editor.
- A successful empty answer differs from timeout, bad JSON, invalid ranges, missing service and revoked permission.
- Multiple targets do not silently select the first. Traversal, symlink escapes, unrelated worktrees and inaccessible target paths are refused on the host.
- Disablement, tab switch and runtime switch discard pending work. Existing imports, save behavior and read-only protections are unchanged.
- Web is the first live run. Desktop and mobile use the shared runtime when supported; VS Code does not load SDK extensions and remains unsupported. Do not advertise a runtime until its relevant path has been exercised.
- Run the focused SDK tests, `bun run check:changed` before committing source changes, and the affected runtime live checks. A design review alone is not proof of working navigation.
