"""Back office API (``/storefront/<business>/v1/admin/``) for the storefront admin panel.

Staff are Bizora users with an active ``BusinessMembership`` in the store's business. Every
write goes to the same canonical rows the storefront reads (catalog, stock, orders, payments),
records an ``app.DomainAudit`` entry, and follows Bizora's order and payment state machines.
"""
