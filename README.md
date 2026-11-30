# Tern Talk

Send a prompt to another [omp](https://github.com/can1357/oh-my-pi) session in Tern by block name. The recipient works in its own session; the sender can keep working while omp shows that a reply is pending. A plain reply is displayed without starting another model turn.

## Install

Tern Talk v0.2.0 targets omp 19.1.1 and Tern 0.9.13. Each machine needs [Tailscale](https://tailscale.com) on your tailnet and Tern. From any one of them, run:

```sh
git clone https://github.com/lmvdz/tern-talk && cd tern-talk
bun setup.ts [-i IDENTITY_FILE] [user@]host ...
```

This sets up this machine and every listed host over SSH, then checks that they can all reach each other. On each host it:

- installs bun and omp if they are missing;
- copies this package to `~/.omp/tern-talk-current` and runs `omp install` on it (the other machines need no GitHub login);
- if Tern is missing, runs `tern remote setup` from this machine to install it;
- on Windows, adds an inbound firewall rule for TCP 7470 from `100.64.0.0/10`, when the SSH user is an admin.

When it finishes it prints one `ok`/`FAIL` line per host. Target hosts need an SSH server: Linux has one; on macOS turn on **System Settings › General › Sharing › Remote Login**; on Windows enable OpenSSH Server. The first time a host refuses every key, setup asks for its password once and installs this machine's key. Run setup again to upgrade every host: it installs to `~/.omp/tern-talk-current`, and each running omp session reloads itself within 15 seconds once it is idle with an empty composer (`/tern-talk reload` does it by hand).

## Use

In an omp session inside Tern, use the native `@` picker for local session mentions and IRC. Tern Talk adds `@host/` entries to that same picker. Select a remote block to insert `agent://host/PID`, then type your message. This is a Tern Talk address, not an IRC destination; it targets the running omp process on that host. Use `@host/NAME` if you want an address that survives a process restart.

```text
agent://macbook/45428 Review the API error handling
@ip-172-31-19-172/ZKAPI Review the API error handling; then here: fix anything the review finds
```

Plain English works too: `tell TERN on lars macbook to check the tests`, `ask MORTG on mac: summarize the budget`, `tell ZKAPI run the ceremony`. The verb is `tell`, `ask`, `message`, `ping` or `have`. Host words match any part of a machine's Tailscale name, display name or OS (`mac`, `linux`, `lars macbook`). Without `on …`, a block on this machine wins, then a unique block of that name on another machine. Text that names no real block, like `tell me about X`, goes to the agent as usual.

The `; then here:` clause runs only in the sender after a reply. Agents can hand work off with `tern_send` and resume from a correlated reply. Every omp session in Tern listens automatically under its tab or block name; `/tern-talk listen NAME` sets an explicit address and `/tern-talk stop` pauses it. Requests from this machine and from your other machines run automatically under the recipient's usual tool approvals. An idle block answers in a new turn. A busy block gets a steer, like a new chat message: it doesn't abort the turn, but omp may skip tool calls that haven't started. The block answers with `tern_reply` and resumes its own work. `/tern-talk reply ID TEXT` answers by hand instead.

Replies show up in the sender. When a reply has a requested follow-up, it can steer the sender’s current turn rather than waiting for it to finish. If the sender is already answering another Tern Talk request, that follow-up waits so the two answers don’t get mixed up.

Listeners renew their registration every 15 seconds. If a session exits without unregistering, its address expires after 90 seconds, even if the OS reuses its process ID.

## How cross-host delivery works

The first omp session on a machine starts `daemon.ts`, a small HTTP service bound only to that machine's Tailscale IPv4 address on port 7470 (`TERN_TALK_PORT` overrides it). It exits two minutes after the last omp session stops listening. The sending machine's name comes from Tailscale: the service maps the WireGuard source address to a tailnet node. It accepts only nodes that belong to the same Tailscale user and are untagged, so there is no separate allowlist. A request to an unknown or stopped alias fails immediately. Messages are limited to 60 KiB.

Versions before 0.2.0 delivered through tern-link and a switchboard window. That transport is gone, so v0.1.x and v0.2.x hosts cannot talk to each other.

## Credit

Earlier local process discovery took its approach from Wolfgang Schoenberger's [tern-control](https://github.com/wolfiesch/tern-control); see [THIRD_PARTY_NOTICES](./THIRD_PARTY_NOTICES) for the upstream MIT notice.
