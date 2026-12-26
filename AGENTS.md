# AGENTS.md

## Commands

Write the change and its tests, review the diff, then stop: tests, builds, lint,
typechecks, benchmarks, installs, image builds and migrations run only when the
user asks, or when a reported problem cannot be diagnosed without them. Then run
the smallest command that answers the question, once; an earlier result still
valid is not measured again. CONTRIBUTING.md's "run the checks" is for the person
opening the pull request: say which checks you did not run.

Never do anything destructive just to validate.

## Architecture conventions

Read and follow [docs/clean-architecture.md](docs/clean-architecture.md) before
changing backend, mobile or landing code. It is the reference for layer ownership,
dependency injection, naming and the documented pragmatic exceptions.

- Keep domain independent and dependencies directed inward; never bypass a layer
  through a provider or a re-export.
- Backend modules use classes and constructor-injected ports. Infrastructure is
  selected in providers, not in use cases. Controllers resolve use cases from
  provider bindings; never assemble them with `new`.
- Frontend components and hooks use functions; inject connectors through the
  existing context/query helpers instead of importing concrete implementations.
- Preserve behavior during architecture cleanup; fix concrete violations without
  adding speculative abstractions or reorganizing unrelated features.
- Update the architecture guide when a convention changes.

## Mandatory contextual logging

Follow the logging section in [docs/clean-architecture.md](docs/clean-architecture.md).
Every business operation must emit a structured completion/refusal/failure log.
Use the existing request/action logger, job context, mobile telemetry port or
injected landing logger. Carry the available operation/use case, request/trace,
user/household/entity IDs, duration, outcome and structured error context.
Include non-sensitive business parameters through the explicit allowlist only;
never dump request bodies, arguments, results, secrets or personal free text.
Preserve context across awaits and isolate concurrent requests/jobs. Remote
telemetry being disabled must not silently remove local logging.
