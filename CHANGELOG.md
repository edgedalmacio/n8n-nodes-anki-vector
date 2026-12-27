# Changelog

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
