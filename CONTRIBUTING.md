# Contributing

Contributions are always welcome, no matter how large or small!

We want this community to be friendly and respectful to each other. Please follow it in all your interactions with the project. Before contributing, please read the [code of conduct](./CODE_OF_CONDUCT.md).

## Development workflow

This project is a monorepo managed using [Yarn workspaces](https://yarnpkg.com/features/workspaces). It contains the following packages:

- The library package in the root directory.
- An example app in the `example/` directory.

To get started with the project, run `yarn` in the root directory to install the required dependencies for each package:

```sh
yarn
```

> Since the project relies on Yarn workspaces, you cannot use [`npm`](https://github.com/npm/cli) for development.

The [example app](/example/) demonstrates usage of the library. You need to run it to test any changes you make.

It is configured to use the local version of the library, so any changes you make to the library's source code will be reflected in the example app. Changes to the library's JavaScript code will be reflected in the example app without a rebuild, but native code changes will require a rebuild of the example app.

If you want to use Android Studio or XCode to edit the native code, you can open the `example/android` or `example/ios` directories respectively in those editors. To edit the Objective-C or Swift files, open `example/ios/ReactNativeBlurExample.xcworkspace` in XCode and find the source files at `Pods > Development Pods > @sbaiahmed1/react-native-blur`.

To edit the Java or Kotlin files, open `example/android` in Android studio and find the source files at `sbaiahmed1-react-native-blur` under `Android`.

You can use various commands from the root directory to work with the project.

To start the packager:

```sh
yarn example start
```

To run the example app on Android:

```sh
yarn example android
```

To run the example app on iOS:

```sh
yarn example ios
```

Make sure your code passes TypeScript and ESLint. Run the following to verify:

```sh
yarn typecheck
yarn lint
```

To fix formatting errors, run the following:

```sh
yarn lint --fix
```

Remember to add tests for your change if possible. Run the unit tests by:

```sh
yarn test
```

### Commit message convention

We follow the [conventional commits specification](https://www.conventionalcommits.org/en) for our commit messages:

- `fix`: bug fixes, e.g. fix crash due to deprecated method.
- `feat`: new features, e.g. add new method to the module.
- `refactor`: code refactor, e.g. migrate from class components to hooks.
- `docs`: changes into documentation, e.g. add usage example for the module..
- `test`: adding or updating tests, e.g. add integration tests using detox.
- `chore`: tooling changes, e.g. change CI config.

Our pre-commit hooks verify that your commit message matches this format when committing.

### Linting and tests

[ESLint](https://eslint.org/), [Prettier](https://prettier.io/), [TypeScript](https://www.typescriptlang.org/)

We use [TypeScript](https://www.typescriptlang.org/) for type checking, [ESLint](https://eslint.org/) with [Prettier](https://prettier.io/) for linting and formatting the code, and [Jest](https://jestjs.io/) for testing.

Our pre-commit hooks verify that the linter and tests pass when committing.

### Device tests

[Maestro](https://maestro.dev) flows in `example/.maestro/flows` drive the example app on a device: they open every tab, run every benchmark scene, and check that taps reach the right view for each `pointerEvents` mode. Pull requests that change native code, the library's source or the example app run them on real Android phones on BrowserStack, and on an iOS simulator on a macOS runner. Real iPhones on BrowserStack need an app signed with an Apple certificate, which the repository doesn't have.

To run them yourself, install a release build of the example app, which runs without Metro, then run Maestro on an emulator or a simulator.

On Android:

```sh
yarn example expo prebuild --platform android
(cd example/android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a)
adb install -r example/android/app/build/outputs/apk/release/app-release.apk
maestro test example/.maestro
```

On iOS, with a simulator booted:

```sh
yarn example expo prebuild --platform ios
(cd example/ios && xcodebuild -workspace BlurExample.xcworkspace -scheme BlurExample -configuration Release -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath build/dd ARCHS=arm64)
xcrun simctl install booted example/ios/build/dd/Build/Products/Release-iphonesimulator/BlurExample.app
maestro test example/.maestro
```

When you add a screen or a scene, add a flow for it, and give the elements it taps a `testID`. A new benchmark scene also needs an entry in `example/.maestro/flows/scenes.yaml`.

### Documentation

The documentation site lives in [`website/`](./website) (an Astro project) and is the source of truth for the docs — the root `README.md` is intentionally short and links to it.

**When you change the public API — add or rename a prop, change a default, add or remove a component, change platform support or requirements, or make a breaking change — update the website in the same pull request.** In particular:

- Prop tables are data-driven from `website/src/content/props-data/*.ts` — edit the relevant file.
- Component guides and the props reference live in `website/src/content/docs/*.mdx`.
- Requirements / setup changes go in `website/src/content/docs/installation.mdx`.
- Breaking changes go in `website/src/content/docs/migration.mdx`.

Run `cd website && yarn build` to confirm the site still builds (the website is a standalone package, not part of the root Yarn workspace).

### Publishing to npm

Releases are a manual step that runs in GitHub Actions. Pushing to `main` does not release anything.

1. Make sure the commits on `main` follow [Conventional Commits](https://www.conventionalcommits.org/en). They become the changelog: `feat:` under Features, `fix:` under Bug Fixes, `perf:`, `revert:` and `docs:` in their own sections, and `BREAKING CHANGE` footers at the top. `chore:`, `ci:`, `test:`, `build:`, `refactor:` and `style:` commits are left out. A stable version's notes cover everything since the last stable version, so `7.0.0` lists all of v7, not only what changed since its last beta; a beta's notes cover what changed since the previous release.
2. On GitHub, open **Actions > Release > Run workflow** on `main` and pick the version bump. `prerelease` releases the next beta, published under the npm tag `beta`: `7.0.0-beta.6` goes to `7.0.0-beta.7`, and a stable version starts the beta of the next version the commits call for (for example `7.0.0` to `7.1.0-beta.0` after a `feat:`). From a beta, `patch` and `minor` both release the stable version (`7.0.0`) under the npm tag `latest`. To release a specific version instead, type it in **Exact version** (for example `7.0.0` or `7.0.0-beta.7`); it overrides the bump. Tick **Dry run** first to see the version and changelog without changing anything.
3. The workflow runs lint, typecheck and tests, builds the package, then runs `yarn release` ([release-it](https://github.com/release-it/release-it)). That bumps `package.json`, updates `CHANGELOG.md`, commits and tags `vx.y.z` on `main`, and creates the GitHub release with the changelog as its notes. Only after the push to `main` succeeds does it publish to npm, so a release that cannot be pushed (for example because a pull request was merged during the run) publishes nothing; run it again. It then starts the **Release APK** workflow, which attaches the example app's APK to the GitHub release.

If the npm publish fails after the push, the release commit and tag are already on `main`. Run the workflow again with **Exact version** set to that version: it checks out that version's tag, runs the checks and the build on it, and only publishes it, so pull requests merged in the meantime are not included.

Publishing uses npm [trusted publishing](https://docs.npmjs.com/trusted-publishers), so no npm token is stored in the repository and no one-time password is needed.

### Scripts

The `package.json` file contains various scripts for common tasks:

- `yarn`: setup project by installing dependencies.
- `yarn typecheck`: type-check files with TypeScript.
- `yarn lint`: lint files with ESLint.
- `yarn test`: run unit tests with Jest.
- `yarn example start`: start the Metro server for the example app.
- `yarn example android`: run the example app on Android.
- `yarn example ios`: run the example app on iOS.

### Sending a pull request

> **Working on your first pull request?** You can learn how from this _free_ series: [How to Contribute to an Open Source Project on GitHub](https://app.egghead.io/playlists/how-to-contribute-to-an-open-source-project-on-github).

When you're sending a pull request:

- Prefer small pull requests focused on one change.
- Verify that linters and tests are passing.
- If you changed the public API, update the `website/` docs in the same PR (see [Documentation](#documentation)).
- Review the documentation to make sure it looks good.
- Follow the pull request template when opening a pull request.
- For pull requests that change the API or implementation, discuss with maintainers first by opening an issue.
