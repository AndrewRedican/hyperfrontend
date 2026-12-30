# Architecture

How [`@hyperfrontend/state-machine`](https://www.hyperfrontend.dev/docs/libraries/state-machine/) turns five lifecycle actions into named states, and how its event layer and classes build on one store. Everything below the classes is a pure function of four booleans; everything above them is a way of dispatching those actions and hearing what changed.

## System Overview

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
graph TB
    subgraph Events["Events"]
        Store["Store + rootReducer<br/>(four flags)"] -->|every dispatch| Derived["derivedState<br/>(ten named states)"]
        Derived -->|compared with the previous| Handlers["Handlers of each state<br/>that turned on"]
    end

    Coord["Coordinated<br/>AsyncProcess"] -->|one per process| AsyncOp["AsyncOperation"]
    AsyncOp -->|"start, then success or fail"| Store
```

Every step runs synchronously inside [`dispatch`](https://www.hyperfrontend.dev/docs/libraries/state-machine/store/#api-Store-method-dispatch): by the time it returns, the state is stored, every listener has run and every handler whose state turned on has been called.

Each layer also works alone: a [`Store`](https://www.hyperfrontend.dev/docs/libraries/state-machine/store/#api-Store) without events, or the selectors over state another store holds. [`LifecycleAwareComponent`](https://www.hyperfrontend.dev/docs/libraries/state-machine/lifecycle-aware-component/#api-LifecycleAwareComponent) stands apart: it keeps its own five flags and callback sets and uses none of this.

## Module Composition

Each row is an entry point; the root entry re-exports them all.

| Entry                                                                                                                     | Responsibility                                                            |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [`/actions`](https://www.hyperfrontend.dev/docs/libraries/state-machine/actions/)                                         | Action creators and the type constants the reducer keys on                |
| [`/state`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state/)                                             | The initial state, all four flags false                                   |
| [`/reducer`](https://www.hyperfrontend.dev/docs/libraries/state-machine/reducer/)                                         | The handler table that applies an action to the state                     |
| [`/store`](https://www.hyperfrontend.dev/docs/libraries/state-machine/store/)                                             | Holds one state, runs the reducer on dispatch, notifies listeners         |
| [`/selectors`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/)                                     | Pure predicates from the four flags to the named states                   |
| [`/state-change`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state-change/)                               | The previous and current derived state, with callbacks on every addition  |
| [`/events`](https://www.hyperfrontend.dev/docs/libraries/state-machine/events/)                                           | A store plus a state change, calling handlers when a named state turns on |
| [`/async-operation`](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/)                         | Dispatches start, success and fail around one promise-returning function  |
| [`/coordinated-async-operation`](https://www.hyperfrontend.dev/docs/libraries/state-machine/coordinated-async-operation/) | Starts, pauses or cancels several async operations together               |
| [`/lifecycle-aware-component`](https://www.hyperfrontend.dev/docs/libraries/state-machine/lifecycle-aware-component/)     | Base class with initializing, ready, starting, stopping and active flags  |
| [`/models`](https://www.hyperfrontend.dev/docs/libraries/state-machine/models/)                                           | Shared types and the event-name constant                                  |

## State Model

The stored state is four booleans, all false in [`createInitialState`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state/#api-createInitialState). Nothing else is kept: a payload, or the error a fail action carries, never reaches the state. [`rootReducer`](https://www.hyperfrontend.dev/docs/libraries/state-machine/reducer/#api-rootReducer) picks a handler by action type, returns the state unchanged for a type it does not know, and otherwise sets the flags below; "kept" means the previous value carries over.

| Action  | inProgress | success | fail  | halt  |
| ------- | ---------- | ------- | ----- | ----- |
| START   | true       | kept    | kept  | kept  |
| PAUSE   | true       | kept    | kept  | true  |
| CANCEL  | false      | kept    | kept  | true  |
| SUCCESS | false      | true    | false | false |
| FAIL    | false      | false   | true  | false |

The whole design rests on the START row. It raises the in-progress flag and leaves the last outcome in place, so a second run can tell whether the first one failed or succeeded. The named states are pure functions of the four flags, and [`derivedState`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-derivedState) returns all ten. They overlap rather than partition: a paused run is also in progress, and a cancelled first run is also not started.

| State      | inProgress | success     | fail        | halt | Meaning                             |
| ---------- | ---------- | ----------- | ----------- | ---- | ----------------------------------- |
| notStarted | false      | false       | false       | any  | No outcome recorded and not running |
| inProgress | true       | any         | any         | any  | Running                             |
| done       | false      | either true | either true | any  | An outcome recorded, not running    |
| successful | false      | true        | false       | any  | Last run succeeded                  |
| failed     | false      | false       | true        | any  | Last run failed                     |
| retrying   | true       | false       | true        | any  | Running after a failure             |
| restarting | true       | true        | false       | any  | Running after a success             |
| halted     | any        | any         | any         | true | Paused or cancelled                 |
| paused     | true       | any         | any         | true | Halted while running                |
| cancelled  | false      | false       | false       | true | Halted with no outcome recorded     |

## State Transitions

The main paths, named by the most specific state that holds after each action:

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
stateDiagram-v2
    [*] --> NotStarted
    NotStarted --> InProgress: START
    InProgress --> Successful: SUCCESS
    InProgress --> Failed: FAIL
    Successful --> Restarting: START
    Failed --> Retrying: START
    Restarting --> Successful: SUCCESS
    Restarting --> Failed: FAIL
    Retrying --> Successful: SUCCESS
    Retrying --> Failed: FAIL
    InProgress --> Paused: PAUSE
    InProgress --> Cancelled: CANCEL
    Paused --> Cancelled: CANCEL
    Cancelled --> Paused: START
```

Paused and Cancelled also leave by SUCCESS or FAIL, the only actions that clear the halt flag. So there is no resume: a START after a pause or a cancel leaves the state paused. [`AsyncOperation`](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/#api-AsyncOperation) does not stop its process on cancel or pause, so in practice a halted operation leaves the halt when its process settles.

## Edge-Triggered Events

[`Events`](https://www.hyperfrontend.dev/docs/libraries/state-machine/events/#api-Events) owns a private [`Store`](https://www.hyperfrontend.dev/docs/libraries/state-machine/store/#api-Store) and a [`StateChange`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state-change/#api-StateChange). On every dispatch it passes `derivedState(state)` to [`addItem`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state-change/#api-StateChange-method-addItem), which moves the current state to previous and runs the comparison. The comparison walks the nine names of the [`event`](https://www.hyperfrontend.dev/docs/libraries/state-machine/models/#api-event) constant in declared order. A name fires when its flag was false before, or there was no state before, and is true now. The [events page](https://www.hyperfrontend.dev/docs/libraries/state-machine/events/) lists what that means for handlers.

[`AsyncOperation`](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/#api-AsyncOperation) is an [`Events`](https://www.hyperfrontend.dev/docs/libraries/state-machine/events/#api-Events) that dispatches for you: START before the process, then SUCCESS or FAIL when it settles. Its cancel and pause only dispatch. [`CoordinatedAsyncProcess`](https://www.hyperfrontend.dev/docs/libraries/state-machine/coordinated-async-operation/#api-CoordinatedAsyncProcess) keeps one private operation per registered process.

## Links

- [Package overview](https://www.hyperfrontend.dev/docs/libraries/state-machine/): what the package is for and how to start
- [Track an async task without loading flags](https://www.hyperfrontend.dev/docs/guides/track-an-async-task-without-loading-flags/): the async states rendered as screens
- [Make a service safe to use before it is ready](https://www.hyperfrontend.dev/docs/guides/make-a-service-safe-to-use-before-it-is-ready/): a service built on the lifecycle-aware component
- [API reference](https://www.hyperfrontend.dev/docs/libraries/state-machine/#api-reference): every export with its signature
