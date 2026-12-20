# Home Assistant Voice Integration Guide

This service exposes four voice-friendly endpoints under `/api/ha/*` designed to pair with Home Assistant `rest_command` entries and Assist sentence triggers.

All project name lookups trim whitespace and match **case-insensitively** against active projects. Every endpoint returns JSON with a short `message` field that Assist can speak directly back to you.

## 1. Add `rest_command` entries

Add the following to your Home Assistant `configuration.yaml` (replace `192.168.1.50:3000` with your Ubuntu Server's IP/hostname and port).

If you set `API_KEY` in the tracker's `.env`, store the same value in Home Assistant's `secrets.yaml` as `project_tracker_api_key`. If you left `API_KEY` blank for LAN-only use, you can omit the `headers` block.

```yaml
rest_command:
  project_tracker_create:
    url: "http://192.168.1.50:3000/api/ha/create"
    method: POST
    content_type: "application/json"
    headers:
      X-API-Key: !secret project_tracker_api_key
    payload: '{"name": "{{ name }}"}'

  project_tracker_start:
    url: "http://192.168.1.50:3000/api/ha/start"
    method: POST
    content_type: "application/json"
    headers:
      X-API-Key: !secret project_tracker_api_key
    payload: '{"name": "{{ name }}"}'

  project_tracker_stop:
    url: "http://192.168.1.50:3000/api/ha/stop"
    method: POST
    content_type: "application/json"
    headers:
      X-API-Key: !secret project_tracker_api_key
    payload: '{"name": "{{ name }}"}'

  project_tracker_complete:
    url: "http://192.168.1.50:3000/api/ha/complete"
    method: POST
    content_type: "application/json"
    headers:
      X-API-Key: !secret project_tracker_api_key
    payload: '{"name": "{{ name }}"}'
```

Restart Home Assistant (or reload REST commands) after saving `configuration.yaml`.

## 2. Create Assist Voice Automations

Each automation listens for a custom Assist sentence with a `{project}` wildcard, calls the matching `rest_command`, and speaks the response `message` back through Assist using `set_conversation_response`.

```yaml
automation:
  - alias: "Voice: Create Project"
    trigger:
      - trigger: conversation
        command:
          - "Create project {project}"
          - "New project {project}"
    action:
      - action: rest_command.project_tracker_create
        data:
          name: "{{ trigger.slots.project }}"
        response_variable: api_res
      - set_conversation_response: >-
          {{ api_res.content.message if api_res.content is mapping and 'message' in api_res.content else 'Could not reach the project time tracker.' }}

  - alias: "Voice: Start Project"
    trigger:
      - trigger: conversation
        command:
          - "Start project {project}"
          - "Resume project {project}"
    action:
      - action: rest_command.project_tracker_start
        data:
          name: "{{ trigger.slots.project }}"
        response_variable: api_res
      - set_conversation_response: >-
          {{ api_res.content.message if api_res.content is mapping and 'message' in api_res.content else 'Could not reach the project time tracker.' }}

  - alias: "Voice: Stop Project"
    trigger:
      - trigger: conversation
        command:
          - "Stop project {project}"
          - "Pause project {project}"
    action:
      - action: rest_command.project_tracker_stop
        data:
          name: "{{ trigger.slots.project }}"
        response_variable: api_res
      - set_conversation_response: >-
          {{ api_res.content.message if api_res.content is mapping and 'message' in api_res.content else 'Could not reach the project time tracker.' }}

  - alias: "Voice: Complete Project"
    trigger:
      - trigger: conversation
        command:
          - "Complete project {project}"
          - "Finish project {project}"
    action:
      - action: rest_command.project_tracker_complete
        data:
          name: "{{ trigger.slots.project }}"
        response_variable: api_res
      - set_conversation_response: >-
          {{ api_res.content.message if api_res.content is mapping and 'message' in api_res.content else 'Could not reach the project time tracker.' }}
```

## 3. Spoken Behavior Summary

- **"Create project essentials"** — Creates active project `essentials`. Errors cleanly (`409`) if an active project with that name already exists.
- **"Start project essentials"** — Starts a timer for `essentials`. Leaves other running projects untouched so you can batch multiple kite builds concurrently. Errors (`404`) if no active project matches.
- **"Stop project essentials"** — Logs the stop time and reports both the session duration and total accumulated time.
- **"Complete project essentials"** — Auto-stops any running timer on `essentials`, archives the project as completed, reports the final total build time, and immediately frees the name `essentials` for your next build.
