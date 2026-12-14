# NRP Performance — iDrive apps

NRP Performance apps for BMW iDrive 7 / iDrive 8 (MGU) head units.

Based on **ENJATZ/idrive7-apps** (MIT), which derives from
cauliflowermossgrape/idrive7-apps. The original MIT LICENSE and notices are retained.

## Apps
- **NRP Performance** (`m_drive`) — live engine gauges + MHD map switching, exhaust
  flap and Max Cooling. Car controls ship **OFF**; nothing is sent to the car unless
  explicitly enabled (for an MHD-equipped car).
- **NRP Dashboard** (`nrp_dash`) — read-only engine gauges. Nothing is ever sent to the car.

Both target iDrive 7 and iDrive 8 (`mguHmi: ["ID7","ID8"]`); ID8 is UI-validated and
pending a check on a physical ID8 car.

## Build / preview
```
python3 kit/tools/build.py --preview-only <id>
node kit/tools/preview.js dist/<id> out render
```

The original project README is kept as `README-upstream.md`.
