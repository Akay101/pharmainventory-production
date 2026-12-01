// Access management in the UI: hide what a user can't use. The server
// enforces the same rules on every request; this only keeps the screen honest.
import { useLocation } from "react-router-dom";
import { useAuth } from "../../App";
import NoAccessPage, { SECTION } from "./NoAccessPage";
import FeatureLockedPage from "./FeatureLockedPage";
import { hasFeature, moduleAllows, moduleFeature } from "../../lib/features";

/** { read, create, update, delete, any } for one module */
export function useAccess(module) {
  const { can } = useAuth();
  const read = can(module, "read");
  const create = can(module, "create");
  const update = can(module, "update");
  const del = can(module, "delete");
  return { read, create, update, delete: del, any: create || update || del };
}

/** Renders children only when the user may do `action` in `module` */
export function Can({ module, action = "read", children, fallback = null }) {
  const { can } = useAuth();
  return can(module, action) ? children : fallback;
}

/**
 * Route guard: the page, the "no access" page (the user's own access), or the
 * locked page (not in the pharmacy's plan, or switched off by DavaDesk).
 * `feature`: the pharmacy feature the page needs, when it isn't just the module.
 */
export function RequireAccess({ module, action = "read", adminOnly = false, feature = null, title = null, children }) {
  const { userCan, isAdmin } = useAuth();
  const location = useLocation();
  const allowed = adminOnly ? isAdmin : userCan(module, action);
  if (!allowed) return <NoAccessPage module={adminOnly ? "users" : module} action={action} path={location.pathname} />;
  if (feature && !hasFeature(feature)) return <FeatureLockedPage feature={feature} title={title || SECTION[module]} />;
  if (!adminOnly && !moduleAllows(module, action)) {
    return <FeatureLockedPage feature={moduleFeature(module) || module} title={title || SECTION[module]} />;
  }
  return children;
}
