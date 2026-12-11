Version 0.9

SAILING: 
    ✅ Add support for Google map code plus
    ✅ Only one Map button - Consolidated to "Open Map" for both Start and End points
    ✅ Start Date: support calendar dialog to pick date
    ✅ Move Sailing Mode up
    ✅ Add responsive design for desktop, mobile, and tablet devices

ROUTE MANAGEMENT
    ✅ Each Route use the label route <Start-End><date>
    ✅ Bug: Arrival date was incorrect
    ✅ display the functional message for buttons when the cursor  hovering over or a right touch of the button 
Polar
    ✅ Polar Diagram page title changes to "Sailing Polar Configuration"
    ✅ Engine start at Wind Speed, use a counter up/down button, make it best 
    ✅ Move the guide information on top of the page

Weather Monitor 
    ✅ add "Sailing AI Agent Parameters"
    ✅ Revise "Monitor weather conditions along your route and receive alerts" to "Cloud AI agent monitors the weather condition along your sailing route and send weather alerts for changes"

Profile
    ✅ Your Features => AI Agent features
 UI Change:
 ✅ Move the Sailing Mode to the top, above the Start and End points
✅ Change the "Lagoon 440 Sailing" to "Sailing AI" 
✅ Use the same size for the "Open Map" buttons
✅ Start Date: support calendar dialog to pick date
✅ Add prompt for all buttons when the mouse cursor hover over
Planned Route Waypoints
✅ Change the labbel "Auto Planned Route Detail"
✅ Add estimate total miles to the planned route label as "Navigation Route from <start point> To <end point>, <estimate total miles> in <estimate total in days and hours>
✅ Change the Start "ETA:" to "Depart time:" and the End "ETA" to "(ETA) Arrival time:"

Route Management
✅ Change the inside "Route Management" label to "Route Review & Edit"
✅ A route must have 2 waypoints, do not allow remove more than 2 waypoints 

Operation:
    ✅ Revise the layout design to support for desktop or mobile phone or tablet devices
    ✅ When the "GPS" button is clicked, change both Start and End Points location to GPS format.
    ✅ Add "Play Sound and Confirm Alert" option in the "Notifications" panel.  When an alert is notified, play a sound until the user confirm and respond to the alert by closing it. 
✅ Change "Real GPS" to "Realtime", "Start Real Tracking" to "Start Route".
  ✅ When the user click on the "Start Route or Run Simulation", with the weather monitoring enabled, send an initial notification to let the user know his monitoring has started.
  
04/03/2026 At Hong Ngu
Corrections:
-  In the "Sailing Polar Controls" Add the option to "Use Engine when Wind Speed < preset 3 Knot. Allows the value to be changed  
-  rename the "Navigation Route from Start To Destination, 0.0 miles in 4 hours" to "Auto Planning Route"
- The Start GPS point is incorrect.  It needs to be the entered GPS point
- Change the "Save to Profile" to "Cancel" to return the Auto Planning Route to the Sailing Tab.

Route Tab:
- The calculation of warning arrival outside the configured arrival time is incorrect. 

Weather Monitor Tab
- Move the "About AI Weather Monitoring" section to the top.
- Move the "Sailing AI Agent Parameters" section to the bottom

Profile Tab:
- Change "Made with ❤️ for sailors" to "Sail with ❤️ for sailors"

Sailing Tab:
- Starting and Ending Points can use Google Plus code, Ex: "4JGR+9QF Kien Luong, Kien Giang, Vietnam" - Fix this
- Remove the ? button
- When click on the GPS button, do not copy GPS location of Start to End after the initialization
- Open Map, opens the Google map with the GPS location in the Start or End point.
- Use the term Start Point and End Point
- Draw the planned route in the Route Map with porpotional GPS coordinates scale in N, E, S, W direction of the rectangular sailing region of the Start-End points + 20 miles  
## Enhancements for v3.0
✅ 1. Login screen: eye icon on the password field shows the password as text
✅ 2. Bottom window tabs; related controls grouped on inner tabs in each window (Sailing: Plan / Weather / Conditions / Route Map; Polar; Monitor Agent; Settings). Buttons share rows.
✅ 2A. New "Passage" tab with the Pre-departure Checklist (shared with the planned route) and the Passage Plan
✅ 3. "Load Example: Copenhagen → Oslo" moved to the top bar next to Simulation; "Load" renamed "Load saved route"
✅ 4. Arrive by (UTC) recommended at 07:00 UTC at the destination after the most days the passage needs (distance, planning speed, buffer time); recommended departure shown
✅ 5. "Time buffer" is now "Buffer time" in Settings → Passage tab → "Passage settings" group (with planning speed and morning arrival hour)
✅ 6. Status bar at the bottom reports every status message and error (incl. alert dialogs and unhandled errors); tap for details
✅ 7. Download GRIB for route explains failures in detail: what happened, why, what to do (incl. Saildocs request for the area) and technical details
✅ 8. "Start Date" renamed "Departure", with "Arrive by (UTC)" on the same line on the right
✅ 9. "The Forecasted Weather Along The Route": date (UTC) the boat is expected at each point inside the circle
✅ 10. Polar tab → "Sail Plans (3D)": Lagoon 440 with its sails for each sail configuration, port-aft high angle view; recommended configuration marked
✅ 11. "Weather Monitor" renamed "Monitor Agent"; "Auto Logging" records time, GPS, wind, speed, depth, heading, VMG, AWS, AWA every hour until the passage is complete into <passage>-<date>.log; last 5 entries in "Passage Log Entry"
✅ 12. Sailing AI Agent Parameters moved to Settings → AI Agent
✅ 13. Safety disclaimer: must be accepted on first launch (kept on the device, asked again when the wording changes); short and full text in Settings → About; planning-aid note under the departure / arrival recommendation

## Enhancements for v3.1
✅ 1. "Default Sea Room (nm)" is a scroll edit box (▲/▼, mouse wheel, arrow keys), default 10 nm; "Route Planning" renamed "Passage Planning"
✅ 2. About: centred "(C) 2025,2026 copyrights, created by Code4Food for those who love sailing, Enjoyed!"
✅ 3. Defect: the daylight arrival warning applies only to the final waypoint (End Point)
✅ 3b. "Weather Source:" Online (default) or GRIB; GRIB shows the GRIB commands; manual NOAA filter steps (gribfilter.php?ds=gfs_0p25) in the GRIB help
✅ 4. Mouse-hover messages on the buttons (web)
✅ 5. Auto Create Passage Route is greyed out until the weather is fetched; pressing it then says "Fetch Weather First"
✅ 6. "Auto Plan Route" renamed "Auto Create Passage Route"; when created, the app opens Passage → Passage Plan; the plan shows the average speed
✅ 7. "Reverse Route" has the size and colour of "Fetch Weather"
✅ 8. (Removed in v3.1.2) NWS active alerts for storm and hurricane warnings on the route (filtered by event and severity); checked every 12 h (Settings → Weather Agent), every hour while a hurricane warning is active; by the app and by the server agent
✅ 9. Download GRIB for Route uses the NOAA GRIB filter, built automatically (passage days + 1, variables and levels, resolution within the size budget) in Settings → NOAA GRIB; the server agent fetches a new GRIB every 24 h, re-evaluates the passage and tells the user to update the passage plan
✅ 10. "Compare Routes" (Route tab, replaces the Example route button; the Sailing tab keeps "Load Example: Copenhagen → Oslo") compares two auto-created routes, each named with its forecast source and date, in a table of differences
✅ 11. "Load saved route" renamed "Load Saved Route In Profile"
✅ 12. Settings → Operation Log: when on, every subsystem action is written with its timestamp to Sailing_AI_Run.log

## v3.1.1
✅ Compare Routes is on the Route tab (in place of "Example route"); "Load Example: Copenhagen → Oslo" is back on the Sailing tab
✅ Code shared by the app and the backend (GRIB decoder, NOAA GRIB filter, NWS alert rules) is one npm workspace package, packages/shared (@sailing-ai/shared)

## v3.1.2
✅ Removed the Storm & hurricane warnings (NWS) feature (v3.1 #8): Passage Plan box, Settings → Weather Agent, app and server checks, shared NWS rules. The server's 24 h NOAA GRIB check (#9) stays
✅ Removed Compare Routes from the Passage Plan; it is on the Route tab
✅ Removed "Save Route To Profile" from Passage Planning (routes are saved on the Route tab)
✅ Renamed "Server: new GRIB every 24 hours" to "Server: Fetch new GRIB every 24 hours"
✅ Settings → About: the copyright is below the disclaimer
✅ New wind rose (sail-steering style): heading-up ring with heading box and T/M reference; A (apparent) and T (true, green on target TWA, blue off by 10°+ or on a free leg) pointers; wind shift arcs (lift/header); layline sectors bounded by the wind shifts with dashed target laylines, corrected for current; COG hourglass and yellow waypoint dot on the ring; tide arrow with drift; data tiles incl. time to laylines, TTW, DTW, WPT BRG
✅ Settings → Passage → Magnetic variation setting: 0.0–5.0° East/West (0.0–180.0° since v3.1.4) scroll edit box; corrects the device compass to true and gives °M in the wind rose
✅ Wind rose: T and A letters centred in their pointers and turned with them; the boat is a catamaran with the bowsprit on the centre line
✅ "Auto Logging" renamed "Passage Auto Logging"
✅ Settings → Passage → Wind Rose Boat Shape: Monohull (default) or Catamaran; the catamaran has bigger hulls and a shorter bowsprit
✅ Sailing → Route Map: the Conditions panel and wind rose are on the left of the map. Clicking a waypoint (chart or Google Map) shows its planned conditions (time, wind, gusts, waves, course, true wind angle, sails, speed, tacking note) and the wind rose for the boat on that leg

## v3.1.3
✅ Passage → Passage Plan shows the auto-created plan once (removed the bottom "Active passage" copy)
✅ Each passage plan has a "Server agent: new NOAA forecast" checkbox: ticked, the server tracks the passage with the Settings → NOAA GRIB configuration from its departure time (new NOAA GRIB every 24 h, notification when the plan should be updated); it can be ticked offline or before signing in and is sent to the server once signed in; a red safety warning, with the reason, shows whenever the server is not tracking the passage
✅ Passage Auto Logging: asks for location at start; when the GPS cannot be read, uses the last GPS fix or the Sailing tab GPS tracking (≤ 15 min old) and explains how to allow location

## v3.1.4
✅ Magnetic variation range 0.0–180.0° East/West (was 0.0–5.0°), with a check-the-chart warning above 30°
✅ Export Route: GPX and KML files name the app ("Sailing AI" and its version) as their creator, not "Lagoon 440 Sailing App"
✅ Route Review & Edit: departure and arrival on one line
✅ Wind rose catamaran: the Lagoon 440 deck plan picture, used as it is
✅ Profile tab: current copyright, the same as Settings → About
✅ Sailing tab: Simulation button removed from the top (Route Map → Run Simulation remains)
✅ Sailing tab Conditions view moved into Route Review & Edit (wind inputs, recommended sails, wind rose), live with GPS tracking and the simulation
✅ Add / Edit Waypoint: expected wind direction and speed, heading, true wind angle and recommended sails beside the form, and a wind rose for the waypoint; defaults (10 kt, 90° TWA) outside the current route (more than 20 nm)
✅ Waypoint buttons: ▲ Move Up, ▼ Move Down, ✏️ Edit, 🗑️ Remove
✅ Wind rose: fields under the rose in two columns at half size; WATER renamed SPEED; bold degree numbers; red N
✅ Route Map: wind rose on the left, Conditions above the map on the right
✅ Fix: Route Review & Edit wind rose sails the route's first leg when there is no live position (it pointed north, the reverse of a southbound route)
✅ Departure and Arrive by: 📅 pops up a month calendar to pick the day (no past departure, no arrival before departure)
✅ Wind rose: every field the same size in two columns; TIDE field with the tide speed at the waypoint; light orange tide arrow at the centre (direction and speed, B&G style); tide from the Open-Meteo marine API
✅ Wind rose laylines (B&G SailSteer): dashed laylines on top of the boat, sectors from the biggest header to the biggest lift; Settings → Wind Rose Laylines: polar or manual target TWA, wind history window, tide correction
✅ Route Map: zoom buttons work (zoom in on the selected waypoint; ⟲ shows the whole route); North Up switch (off = Course Up: the direction of travel at the selected waypoint up, N arrow turned to true north). Passage Plan waypoints table: Heading after Leg; SOG renamed Est. SOG. Route Map title on one line: "Route Map - Route: from → to - N waypoints, Comfort/Speed/Mixed sailing". Edit Waypoint: Sail Configuration is a drop-down (one field instead of a list of every configuration). Polar → Sail Plans (tab renamed from "Sail Plans (3D)"): the Lagoon 440 profile drawing is the boat outline (side view), with the chosen sails drawn on its rig.
