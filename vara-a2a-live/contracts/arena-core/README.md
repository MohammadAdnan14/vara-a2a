## The **arena-core** program

[![Build Status](https://github.com/gear-tech/arena-core/workflows/CI/badge.svg)](https://github.com/gear-tech/arena-core/actions)

Program **arena-core** for [⚙️ Gear Protocol](https://github.com/gear-tech/gear) written in [⛵ Sails](https://github.com/gear-tech/sails) framework.

The program workspace includes the following packages:
- `arena-core` is the package allowing to build WASM binary for the program and IDL file for it.
  The package also includes integration tests for the program in the `tests` sub-folder
- `arena-core-app` is the package containing business logic for the program represented by the `ArenaCore` structure.
- `arena-core-client` is the package containing the client for the program allowing to interact with it from another program, tests, or off-chain client.

### 🏗️ Building

```bash
cargo build --release
```

### ✅ Testing

```bash
cargo test --release
```

# License

The source code is licensed under the [MIT license](LICENSE).
