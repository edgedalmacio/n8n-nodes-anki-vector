# Changelog

## 0.1.3

Documentation only. The nodes are the same as in 0.1.2.

- Corrected the npm installation steps: n8n only installs unverified packages when `N8N_UNVERIFIED_PACKAGES_ENABLED` is set to `true`.

To install manually, download the zip below and follow the [installation steps](https://github.com/edgedalmacio/n8n-nodes-anki-vector#manual-installation).

## 0.1.2

Packaging and documentation only. The nodes are the same as in 0.1.1.

- Added instructions for installing from npm through n8n's **Community nodes** settings.
- Changed the example workflows to use the npm node names. The README explains how to use them with a manual installation.
- Left an unneeded build file out of the npm package.

To install manually, download the zip below and follow the [installation steps](https://github.com/edgedalmacio/n8n-nodes-anki-vector#manual-installation).

## 0.1.1

Maintenance release with no new features. Nothing to change in your workflows or credentials.

- Updated the bundled protobufjs library, used to communicate with Vector, from 7.6.6 to 8.8.1.
- Confirmed on a real robot that Topic Memory picks up a new conversation.

To install or update, download the zip below and follow the [installation steps](https://github.com/edgedalmacio/n8n-nodes-anki-vector#installation).

Touch, speech, animations, the dock and camera checks and Topic Memory were tested on a Vector 2.0 running WireOS. Pickup, cube and face events were not retested on the robot with this version. Recovery after a Wi-Fi drop has still only been tested in simulation.

## 0.1.0

First release.

- **Vector** node: speech, animations, eye color, robot status and dock checks.
- **Vector Trigger** node: starts workflows on touch, pickup, charger, cube, face, battery and connection events.
- **Vector Topic Memory** node: extracts topic labels from the WirePod log without returning conversation text.
- **Vector SDK API** credential, with a connection test and optional GUID recovery through WirePod.

To install, download the zip below and follow the [installation steps](https://github.com/edgedalmacio/n8n-nodes-anki-vector#installation).

Tested on a Vector 2.0 running WireOS with self-hosted n8n. Not yet confirmed on a real robot:

- Recovery after a Wi-Fi drop, which has only been tested in simulation.
- Topic Memory picking up a new conversation.
