# ClickPulse design decisions

This file records confirmed decisions for the Web admin console (`/admin`). It is served by the [TypeScript service](server/README.md). Check the relevant components and tokens before making changes. Record discrepancies between the running UI and these decisions as defects or open questions.

## Confirmed decisions

### Admin sign-in

- The selected brand-split layout pairs a navy ClickPulse pulse graphic with a separate password form. At narrow widths the brand panel becomes a short header, keeping the form and administrator access notice visible.

### Admin shell

- Use a neutral navigation rail with 14 px labels and 42 px targets.
- Blue identifies the current section through its icon and a short indicator.
- Keep sign-out visually secondary.
- At narrow widths, move the same navigation above the content and place the indicator beneath the current section.

### Information and surfaces

- Group related metrics in one strip with internal dividers.
- Use surface changes for nested groups rather than adding another card level.
- Keep keyboard blue and mouse cyan consistent across themes.
- Use danger color only for warnings and confirmation actions.
- Give the cancel action initial focus in the invitation revocation dialog.

### Controls and interaction

- Keep native selects and enhance the open picker with `appearance: base-select` where supported.
- Browsers without support keep their platform picker.
- Verify the actual expanded menu in light and dark mode, including keyboard selection and Escape.
- Verify navigation and focus at desktop and phone widths.
- Check reduced-motion mode whenever changing interaction feedback.

## Changing this document

Add or change a decision only when the user confirms it, or when a project rule already makes it normative. Include the scope and the evidence or reason. Keep open questions separate from confirmed decisions.
