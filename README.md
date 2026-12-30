# n8n-nodes-anki-vector

[![npm version](https://img.shields.io/npm/v/n8n-nodes-anki-vector)](https://www.npmjs.com/package/n8n-nodes-anki-vector)
[![CI](https://github.com/edgedalmacio/n8n-nodes-anki-vector/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/edgedalmacio/n8n-nodes-anki-vector/actions/workflows/ci.yml)

This is an n8n community node. It lets you control an Anki Vector robot, and start workflows when something happens to it, from self-hosted [n8n](https://n8n.io/).

It connects directly to a Vector on your local network. It is an unofficial community project, not made or endorsed by Anki or Digital Dream Labs.

[Why this node](#why-this-node) · [Ideas to try](#ideas-to-try) · [How it fits together](#how-it-fits-together) · [Installation](#installation) · [Operations](#operations) · [Credentials](#credentials) · [Compatibility](#compatibility) · [Usage](#usage) · [Troubleshooting](#troubleshooting) · [Resources](#resources) · [Version history](#version-history)

## Why this node

WirePod keeps Vector working without the original cloud service. This package connects the robot to everything else you automate in n8n, without writing code against Vector's SDK.

- **Let Vector tell you things.** Speak a reminder, a doorbell alert or the result of another workflow.
- **Let Vector start things.** Petting, picking up or docking the robot, tapping its cube or showing it a face can each run a workflow.
- **Keep an eye on the robot.** Get notified when the battery is low or Vector goes offline.
- **Follow up on conversations.** Use topic labels from the WirePod log without passing on what was said.

## Ideas to try

This package provides the Vector steps. The other information comes from your own n8n workflows, such as a calendar, weather or Home Assistant node.

| Idea | What happens |
| --- | --- |
| Robot rivalry | Vector comments when your robot vacuum starts, gets stuck or finishes. |
| A personality that follows your day | Petting gets a dry reply during work hours and a playful one in the evening. |
| Meeting manners | Your workflows skip speech during calls or at night, and Vector celebrates when the meeting ends. |
| Welcome home | Vector greets you when you arrive. |
| Useful nudges | Vector reminds you to take a break, bring an umbrella or bring in the laundry. |
| Help finding the charger | Measure the light through Vector's camera, turn on a lamp if it is dark, and turn it off once Vector has docked. |
| Household announcements | Vector tells you when a download finishes or a server stops responding. |

Vector is more fun when it does not talk all the time. Add quiet hours, a cooldown and a daily limit to anything that speaks on its own.

## How it fits together

Commands and events travel directly between n8n and the robot over your local network.

**WirePod** is required for setup, because pairing with it gives you the certificate and GUID the credential needs. After that, giving the node WirePod's address is optional:

| | Without the WirePod address | With it |
| --- | --- | --- |
| Speech, animations, status and dock checks | Yes | Yes |
| Vector Trigger events | Yes | Yes |
| Automatic GUID recovery | No | Yes |
| Vector Topic Memory | No | Yes |

**Home Assistant** is not required, and this package does not connect to it. To use both, combine these nodes with n8n's own Home Assistant node, for example to turn on a light when Vector is petted. To go the other way, have a Home Assistant automation call an n8n webhook that makes Vector speak. If another integration also controls the robot, the two can interrupt each other's actions.

## Installation

This package is not verified by n8n. It talks to the robot over gRPC, which needs a bundled library and low-level features that n8n does not allow in verified nodes. The source is public, and npm shows which GitHub commit each version was built from.

n8n blocks unverified packages by default. In self-hosted n8n, as an owner or admin:

1. Set the environment variable `N8N_UNVERIFIED_PACKAGES_ENABLED=true` and restart n8n. This allows any unverified community package to be installed, so only install ones you trust.
2. Go to **Settings > Community nodes** and select **Install**.
3. Enter `n8n-nodes-anki-vector` and confirm that you understand the risks.
4. Search for **Vector** in the node panel.

If you see "not vetted for installation", the setting in step 1 is missing or n8n has not been restarted.

To update, use **Settings > Community nodes**. n8n does not need a restart, but turn any active workflow that uses **Vector Trigger** off and on again so that it uses the new version.

See n8n's [community node installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) for more help.

### Manual installation

Use this if your n8n cannot reach npm, or if you do not want to allow unverified packages. Install the package one way only, not both, or each node appears twice.

1. Download the zip from the [releases page](https://github.com/edgedalmacio/n8n-nodes-anki-vector/releases) and extract it.
2. Copy the `vector-sdk` folder into your persistent n8n custom extensions folder. With Docker this is usually `/home/node/.n8n/custom/` inside the container.
3. Restart n8n and refresh the editor. If you use workers, install the same files on each one.

To build it yourself, use the Node.js version in `.nvmrc`, run `npm ci` and `npm run build`, then copy the contents of `dist/` into that folder instead.

Keep backups and other copies outside the custom folder, because n8n loads every node file inside it.

n8n gives manually installed nodes a different internal name, so workflows made with one method need their Vector nodes replaced to work with the other.

## Operations

**Vector**

| Resource | Operations |
| --- | --- |
| Animation | List Triggers, Play Clip, Play Trigger, Request Fist Bump |
| Dock | Get Contact, Measure Light |
| Robot | Get Status, Set Eye Color |
| Speech | Speak, Speak Then Play Trigger |

**Vector Trigger** starts a workflow on: touch or release, pickup or set down, charger change, cube tap, face observed, battery becomes low, connected, disconnected, and SDK authentication failed.

**Vector Topic Memory** reads the WirePod log and extracts a small, fixed set of topic labels.

## Credentials

You need a Vector that is already paired through [WirePod](https://github.com/kercre123/wire-pod). Create a **Vector SDK API** credential with:

- **Robot IPv4** and **Robot Name**, for example `Vector-A1B2`
- **Robot Certificate (PEM)** and the per-robot **GUID** from your WirePod pairing. Do not use the global GUID.
- **WirePod Base URL**, which is optional. It is needed for Topic Memory and for replacing a rejected GUID automatically. Use the address you open WirePod with, such as `http://192.0.2.20:8080`. If n8n runs in Docker and cannot reach that address, put both containers on the same Docker network and use the WirePod container name instead, such as `http://wirepod:8080`.

n8n tests the connection to Vector when you save, and to WirePod if you set its address. Keep these values in the credential, never in a workflow.

**Request Timeout** defaults to 30 seconds per request. **Customize Timing** exposes delays, cooldowns and polling intervals in milliseconds.

## Compatibility

- Tested with n8n 3.6.8 and 3.7.6, and Node.js 26.
- Developed with Vector 2.0 running WireOS and paired through WirePod. Other combinations need testing.
- Self-hosted n8n only. The node needs direct access to your local network, which n8n Cloud does not allow.

## Usage

Import an example into a new workflow and select your credential on each Vector node:

1. [Say hello](examples/01-speech.json) speaks a greeting.
2. [Good robot](examples/02-animation.json) plays an animation. Use **List Triggers** if your firmware does not have `Feedback_GoodRobot`.
3. [Thank you for a pet](examples/03-petting.json) replies about three seconds after you stop petting the robot. Activate the workflow first.

The examples use the npm node names. For a manual installation, replace `n8n-nodes-anki-vector.` with `CUSTOM.` in the file before importing it.

### Moving the robot

Keep Vector on a clear surface away from edges. Animations keep the wheels still, and only **Request Fist Bump** moves the lift. After a timeout the action may still have happened. If another behavior takes control, the action is cancelled and fails with "Control lost".

The nodes are deliberately not available as AI agent tools.

### Events

The trigger keeps one connection open. After 30 seconds of silence it opens a new one, then reports any touch, pickup or charger change it missed. Repeated strokes count as one touch until the sensor is clear for three seconds.

### Topic Memory

The node reads the log in memory and returns only topic labels and times, never conversation text. The WirePod log can contain conversations from every device that uses it, so only use this on a network you trust.

Store each output and pass it back as the next input, with `enabled` set to `true`. The first run only records a starting point. Run it more often than every three minutes, otherwise each run starts again and finds nothing. `baselineReset` is `true` when that happens.

### GUID recovery

If Vector rejects the GUID and a WirePod URL is set, the node looks up the current GUID, checks it against the same robot and certificate, and retries once. The replacement is kept in memory only. A lookup problem pauses recovery for up to 60 seconds. A GUID the robot rejects pauses it for 15 minutes.

## Troubleshooting

| Symptom | First check |
| --- | --- |
| Unknown node after import | The node names in the JSON match your installation method, and n8n was restarted. |
| Authentication fails | The robot name, IP, certificate and GUID. The error says why recovery failed and when it tries again. |
| Trigger ignores a credential change | Turn the workflow off and on again. The trigger reads the credential only when it starts. |
| Trigger stays quiet | The workflow is active. Select **Connected** to test the connection. |
| Brightness is empty | `cameraError` gives the reason. |
| Topic Memory finds nothing | `status` and `baselineReset` in the output. |

When reporting a problem, include your n8n and firmware versions. Remove credentials, robot identifiers and conversation text.

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)
- [WirePod](https://github.com/kercre123/wire-pod)

## Version history

See [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE.md). Bundled libraries keep their own licenses, listed in `THIRD-PARTY-NOTICES.txt` in each build.

Anki and Vector are trademarks or brands of their respective owners. They are used here only to say which robot this package works with.
