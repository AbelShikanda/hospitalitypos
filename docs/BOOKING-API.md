# External booking API

Channel partners (website, OTA, WhatsApp bot) can create and cancel room
bookings with a venue-scoped bearer token. External bookings appear in the
normal Rooms view with `source = api`, the channel name and the partner's
`external_ref`.

## Create a channel token

Only the owner can issue tokens. Open **Rooms → Booking API**, enter a channel
name and press **Create token**. The token is shown once; store it in the
partner's secret manager. The API equivalent is:

```bash
curl -X POST http://localhost:4000/api/booking-channels \
  -H "Cookie: hpos_session=..." \
  -H "Content-Type: application/json" \
  -d '{"venue_id":"01...","name":"Website"}'
```

Response:

```json
{
  "id": "01...",
  "name": "Website",
  "is_active": true,
  "token": "hpos_bk_...",
  "created_at": "2026-11-29T10:00:00.000Z"
}
```

List channels with `GET /api/booking-channels?venue_id=...` (tokens and hashes
are never returned). Revoke with `PATCH /api/booking-channels/:id` and
`{"is_active":false}`, or `DELETE /api/booking-channels/:id` (also deactivates,
preserving historical bookings).

## Authenticate

Send the token as a bearer token:

```http
Authorization: Bearer hpos_bk_...
```

`X-Booking-Token: hpos_bk_...` is also accepted. A revoked or unknown token
returns `401 {"error":"unauthorized"}`.

## Discover rooms

```bash
curl "http://localhost:4000/api/external/room-types" \
  -H "Authorization: Bearer $TOKEN"

curl "http://localhost:4000/api/external/availability?check_in_date=2026-12-01&check_out_date=2026-12-03&room_type_id=01..." \
  -H "Authorization: Bearer $TOKEN"
```

Availability returns rooms whose status is `available` and that have no
overlapping `booked` or `checked_in` booking. Occupied, cleaning and maintenance
rooms are never offered.

## Create a booking

```bash
curl -X POST http://localhost:4000/api/external/bookings \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "external_ref": "OTA-1001",
    "guest_name": "Amina Yusuf",
    "guest_phone": "+254711222333",
    "guest_email": "amina@example.com",
    "adults": 2,
    "children": 0,
    "check_in_date": "2026-12-01",
    "check_out_date": "2026-12-03",
    "room_type_id": "01...",
    "deposit_minor": 100000,
    "notes": "Late arrival"
  }'
```

- `external_ref` is required and idempotent per channel. Repeating the same
  `external_ref` returns the existing booking with `200` instead of creating a
  duplicate.
- Provide either `room_id` (specific room) or `room_type_id` (allocate the first
  free room of that type). If neither is provided the request fails.
- `adults` defaults to `1`; `children` defaults to `0`.
- `rate_minor` defaults to the room type's `base_rate_minor`.
- Dates are `YYYY-MM-DD`; check-out must be after check-in.
- Money fields are integer minor units (KES cents).
- New bookings start as `booked`. Check-in, folio charges and check-out remain
  staff actions in the POS.

Response (trimmed):

```json
{
  "id": "01...",
  "external_ref": "OTA-1001",
  "status": "booked",
  "guest_name": "Amina Yusuf",
  "adults": 2,
  "children": 0,
  "room_id": "01...",
  "room_number": "101",
  "room_type_name": "Standard",
  "check_in_date": "2026-12-01",
  "check_out_date": "2026-12-03",
  "rate_minor": 850000,
  "deposit_minor": 100000,
  "nights": 2,
  "room_total_minor": 1700000,
  "total_minor": 1700000,
  "paid_minor": 100000,
  "balance_minor": 1600000,
  "source": "api"
}
```

## Read and cancel

```bash
curl "http://localhost:4000/api/external/bookings/OTA-1001" \
  -H "Authorization: Bearer $TOKEN"

curl -X POST "http://localhost:4000/api/external/bookings/OTA-1001/cancel" \
  -H "Authorization: Bearer $TOKEN"
```

Cancelling is idempotent while the booking is `booked` or already `cancelled`.
A checked-in booking returns `409 booking_in_progress`; a completed booking
returns `409 booking_completed`.

## Errors

| Status | Error                    | Meaning                                      |
| ------ | ------------------------ | -------------------------------------------- |
| 400    | `invalid_input`          | Missing/invalid fields                       |
| 400    | `invalid_dates`          | Check-out is not after check-in              |
| 401    | `unauthorized`           | Missing, unknown or revoked token            |
| 404    | `room_not_found`         | Room is outside the channel's venue          |
| 404    | `booking_not_found`      | No booking for this channel and reference    |
| 409    | `room_booked`            | The requested room overlaps another booking  |
| 409    | `no_availability`        | No free room of the requested type           |
| 409    | `booking_in_progress`    | Guest is checked in; cancel from the POS     |
| 409    | `booking_completed`      | Guest has already checked out                |

Webhooks are not part of this contract yet; partners should poll
`GET /api/external/bookings/:external_ref` for status changes.
