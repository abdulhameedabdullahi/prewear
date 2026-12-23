# Alert
Inline messages for success, warning, error and information.

**Consumer provides:** a short title saying what happened, one or two sentences saying what it means and what to do, and an icon.

**Rules**
- Full `*-subtle` ground, icon and title in the matching status colour, body in `text-primary`. No coloured left border.
- Errors say what was not charged or lost (“Nothing was charged”) before the fix.
- Every alert has an icon and a title: colour never carries the meaning alone.
- Place inline where the problem is; use toasts only for background events.
