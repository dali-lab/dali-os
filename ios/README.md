# DALI OS iOS

Native SwiftUI app for DALI OS. It is a room door display for iPad (iOS 18+). The target is still universal, but only the iPad display is built. It talks to the same `dali-api` backend as the web and desktop apps.

- **iPad: room door display.** The iPad hangs between two rooms and shows both side by side: each as available, starting soon, or in use, with what's on now and today's list. People can walk up and **Book now** for 15 minutes to an hour, choose **Custom** (or **Book later** while the room is in use) to drag out any time on any day up to 90 days ahead, or **End early** / **Extend 15 min** a booking, by scanning their DALI wallet pass (ending or extending takes the booker's pass, or Core's). While a DALI event (a SelfCheckIn meeting) is running in a room, that room's panel becomes a check-in station, and while iPad scanning is on from a meeting's page the whole screen is the scanner with a live check-in count.

## Develop

Prereqs: Xcode 16 or later.

```bash
open ios/DaliOS.xcodeproj
```

Pick the `DaliOS` scheme and an iPhone or iPad simulator, then run with ⌘R. To run the tests from the command line:

```bash
xcodebuild test -project ios/DaliOS.xcodeproj -scheme DaliOS \
  -destination 'platform=iOS Simulator,name=iPhone 16'
```

## Layout

```
DaliOS/
  App/          entry point + RootView (room display)
  Core/         AppEnvironment (server URLs), AppSettings, APIClient, Keychain, OSTheme
  RoomDisplay/  the iPad door display: pairing, status panel, day timeline, pass scanner
  Features/   one folder per screen area (Settings, …)
  Assets.xcassets
DaliOSTests/  Swift Testing unit tests
DaliOSUITests/  UI tests (not run in CI)
```

The project uses Xcode's synchronized folders. Any file you add under `DaliOS/` or `DaliOSTests/` is picked up automatically, so you don't need to edit the `.pbxproj` for new files.

## Servers

Debug builds default to **staging**. You can switch between Production, Staging, and Local (`http://localhost:3001`, i.e. `npm run dev`) in Settings → Developer. Release builds always use production.

## Room display

**Pairing.** In DALI OS, go to Core ▸ Rooms, pick one of the two rooms, and choose **Add display**. Pick the other room, then enter the 8-character code on the iPad; it expires after 10 minutes. A display paired before two-room pairing shows one room until you give it a second one with its edit button.

The iPad then gets its own token, which is stored in the Keychain. The token only works on `/api/room-display/*`, for its two rooms. Revoke it from the same page. To unpair from the iPad, press and hold the date in the top right for 3 seconds.

**Demo mode (debug builds only).** Enter `DEMO-ROOM`, `DEMO-EVENT`, `DEMO-SCAN`, or `DEMO-APPLICANTS` as the setup code to see the display with sample data and no server, or launch with `-demoDisplay rooms|event|scan|applicants`. The scanner offers **Simulate a scan** and **Invalid pass** in demo mode and whenever there's no camera (the simulator).

**Kiosk setup.** On the iPad:
- Settings → Accessibility → **Guided Access** on, then triple-click the side button in the app to lock it.
- Keep it on power. The app turns off auto-lock itself.

## Signing

The app signs with the same Apple Developer team as the desktop app: **BrunchLabs, LLC (`JQ28K6Y7JE`)**, using automatic signing. The desktop app's *Developer ID Application* certificate is only for distributing macOS apps outside the App Store, so it can't sign iOS builds. Xcode issues the Apple Development and Distribution certificates for iOS under that same team. To build to a device, sign in to Xcode with an Apple ID on that team.

Bundle ID: `edu.dartmouth.dali.os.ios`.

## Versioning

Bump `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION` in the Xcode project (Target → General → Identity) in every PR that changes the iOS app. The app sends its version with every request as `X-DaliOS-App-Version`, and Core ▸ Rooms shows it next to each display's last check-in, so that is how you tell whether an iPad has the current build.

## TODO before TestFlight

- Sign-in. Don't sign in inside an embedded webview; use `ASWebAuthenticationSession` or device pairing (`/auth/pair/*`), as the desktop and mobile apps do.
- CI build workflow. Unit tests already run on PRs that touch `ios/` (`ios-test` in `.github/workflows/satellites.yml`).
