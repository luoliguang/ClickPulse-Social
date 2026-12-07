# ClickPulse design decisions

This file records confirmed decisions for the desktop WebView and the Web admin console (`/admin`). Check the relevant components and tokens before making changes. Record discrepancies between the running UI and these decisions as defects or open questions.

## Desktop date selection

Daily Card, Daily Trend, Activity Calendar and Daily Records share one calendar dialog. Bind a desktop date button with `datePicker.bind({trigger, title, value, bounds, commit})` in `ui/app.js`. The field supplies a localized title key, its current ISO date, inclusive `{first, today}` bounds and a selection handler. Use `createDateFilter` for chart ranges so both endpoints stay in a draft until Apply. Daily Card updates its preview on selection.

## Web admin decisions

### Admin sign-in

- The selected brand-split layout pairs a navy ClickPulse pulse graphic with a separate password form. At narrow widths the brand panel becomes a short header, keeping the form and administrator access notice visible.

### Admin shell

- Use a neutral navigation rail with 14 px labels and 42 px targets.
- Put the navigation under a small group label (`工作台`) so section names read as second-level destinations. Hide the label with the rail at narrow widths.
- Blue identifies the current section through its icon and a short indicator.
- Keep sign-out visually secondary.
- At narrow widths, move the same navigation above the content and place the indicator beneath the current section.
- The available-invitation KPI is a destination, not a static metric: the whole tile is a button that opens the invitation view and moves focus to the page heading.

### Information and surfaces

- Group related metrics in one strip with internal dividers.
- Use surface changes for nested groups rather than adding another card level.
- Keep keyboard blue and mouse cyan consistent across themes.
- Use danger color only for warnings and confirmation actions.
- Give the cancel action initial focus in the invitation revocation dialog.
- Custom date ranges use an in-app calendar dialog with separate draft and applied dates. Nothing refreshes until Apply; Escape or Cancel discards the draft. The range is capped at 90 inclusive days and future dates are unavailable.
- The activity trend offers a bar/line switch: bars show the keyboard/mouse split of daily totals, lines show each metric separately. Both modes keep the established keyboard blue and mouse cyan.
- Expanding a day in upload status reveals the missing-member rows. Collapse animates the panel closed and keeps the rows mounted for a smooth reopen; reduced-motion completes the change immediately.
- Invitation validity includes an explicit permanent option that stores no expiry, shown as `永久有效` in the ledger. The default remains 30 days.

### Controls and interaction

- Keep native selects and enhance the open picker with `appearance: base-select` where supported.
- Browsers without support keep their platform picker.
- Verify the actual expanded menu in light and dark mode, including keyboard selection and Escape.
- Verify navigation and focus at desktop and phone widths.
- Check reduced-motion mode whenever changing interaction feedback.

## Changing this document

Add or change a decision only when the user confirms it, or when a project rule already makes it normative. Include the scope and the evidence or reason. Keep open questions separate from confirmed decisions.
