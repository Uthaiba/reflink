import { LanguageSwitcher, useLanguage } from "./lib/i18n.jsx";
import { Component, lazy, Suspense, useEffect, useRef, useState } from "react";
import { supabase } from "./lib/supabase.js";
import { confirmClinicalNavigation } from "./lib/clinicalDraftNavigation.js";
import { changeAccountPassword, resolvePasswordChangeMode } from "./lib/passwordChange.js";
import { resolveRecoveryRedirect } from "./lib/recoveryRedirect.js";
import { formatPatientAge, getStatusLabel } from "./lib/referralLabels.js";

const PHCStaffDashboard = lazy(() => import("./components/clinical/PHCStaffDashboard.jsx"));
const ReceivingDashboard = lazy(() => import("./components/clinical/ReceivingDashboard.jsx"));
const NewReferralForm = lazy(() => import("./components/clinical/NewReferralForm.jsx"));
const AdminDashboard = lazy(() => import("./components/dashboards/AdminDashboard.jsx"));
const AnalyticsDashboard = lazy(() => import("./components/dashboards/AnalyticsDashboard.jsx"));
const AnalysisHub = lazy(() => import("./components/dashboards/AnalysisHub.jsx"));
import "./App.css";
import "./reflink-theme-professional.css";
import "./admin-dashboard-modern.css";
import "./reflink-clinical-accessibility.css";
import "./referral-print.css";
import "./reflink-logo.css";
import "./workspace-ui.css";
import "./clinical-layout.css";

// Keep session controls mounted during route loading. No automated reload or
// draft deletion if an asset fails to load or a workspace cannot render.
class WorkspaceLoadBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section className="dashboard-card" role="alert">
        <h3>Unable to open this workspace</h3>
        <p>Check your connection. If you were editing a referral, verify whether a draft was saved before refreshing. Do not submit the same referral again without checking its status.</p>
      </section>
    );
  }
}

/* =========================================================
   MAIN APP
   ========================================================= */

function App() {
  const language = useLanguage();
  const { t } = language;
  const [screen, setScreen] = useState("home");
  const [role, setRole] = useState(null);
  const [profile, setProfile] = useState(null);

  const [dashboardView, setDashboardView] =
    useState("overview");

  const [dashboardFilter, setDashboardFilter] =
    useState("all");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loading, setLoading] = useState(false);

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [passwordError, setPasswordError] = useState("");
  const [passwordMessage, setPasswordMessage] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordOutcome, setPasswordOutcome] = useState(null);
  const passwordChangeInFlight = useRef(false);
  const passwordChangeLocked = ["confirmed", "account_pending", "unknown"].includes(passwordOutcome);

  /* =========================================================
   LOGIN / AUTHENTICATION
   ========================================================= */

const authEpoch = useRef(0);
const openProfile = async (user, epoch) => {
    // 2. Load REFLINK profile
    const {
      data: userProfile,
      error: profileError,
    } = await supabase
      .from("profiles")
      .select(
        "id, full_name, role, facility_id, must_change_password"
      )
      .eq("id", user.id)
      .single();

    if (epoch !== authEpoch.current) return;
    if (profileError || !userProfile || userProfile.id !== user.id) {
      console.error(
        "Profile loading error:",
        profileError
      );

      setLoginError(
        "Your REFLINK profile could not be verified. Check your connection and sign in again. If this continues, contact the system administrator."
      );

      setRole(null);
      setProfile(null);
      setScreen("login");
      return;
    }

    // 3. Normalize role
    const normalizedRole =
      String(userProfile.role || "")
        .trim()
        .toLowerCase();

    let applicationRole = null;

    if (normalizedRole === "phc_staff") {
      applicationRole = "PHC Staff";
    } else if (
      normalizedRole === "receiving_staff"
    ) {
      applicationRole = "Receiving Facility";
    } else if (
      normalizedRole === "administrator"
    ) {
      applicationRole = "Administrator";
    }

    // 4. Reject unsupported roles
    if (!applicationRole) {
      console.error(
        "Unsupported REFLINK role:",
        userProfile.role
      );

      setLoginError(
        `Your REFLINK account has an unsupported role: "${userProfile.role}". Please contact the system administrator.`
      );

      await supabase.auth.signOut();
      return;
    }

    // 5. Store authenticated profile
    setProfile({
      ...userProfile,
      auth_user_id: user.id,
    });

    setRole(applicationRole);

    if (userProfile.must_change_password) {
      setPasswordOutcome(null);
      setPasswordError("");
      setPasswordMessage(
        "Your account was created with a temporary password. Please set your own password before continuing."
      );
      setPasswordForm({
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
      });
      setScreen("change-password");
      return;
    }

    // 6. Reset dashboard state
    setDashboardView("overview");
    setDashboardFilter("all");

    // 7. Open dashboard
    setScreen("dashboard");

};
const handleSignIn = async () => {
  const epoch = ++authEpoch.current;
  setLoginError("");
  setLoading(true);

  try {
    // 1. Authenticate with Supabase
    const { data, error } =
      await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

    if (error) {
      setLoginError(error.message);
      return;
    }

    const user = data?.user;

    if (!user) {
      setLoginError(
        "Authentication succeeded, but no user account was returned."
      );
      return;
    }

    setPassword("");
    await openProfile(user, epoch);
  } catch (error) {
    console.error(
      "Unexpected authentication error:",
      error
    );

    setLoginError(
      error?.message ||
      "An unexpected error occurred while signing in."
    );
  } finally {
    setLoading(false);
  }
};

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION" && session?.user && authEpoch.current === 0 &&
          !location.hash.includes("type=recovery") && !location.search.includes("type=recovery")) {
        const epoch = authEpoch.current;
        setTimeout(async () => {
          if (epoch !== authEpoch.current) return;
          try {
            const {data, error} = await supabase.auth.getUser();
            if (epoch !== authEpoch.current) return;
            if (error || data?.user?.id !== session.user.id) {
              setLoginError("Unable to verify your session. Check your connection and sign in again.");
              setScreen("login");
              return;
            }
            await openProfile(data.user, epoch);
          } catch {
            if (epoch === authEpoch.current) {
              setLoginError("Unable to resume. Check your connection and sign in again.");
              setScreen("login");
            }
          }
        }, 0);
      }
      if (event === "SIGNED_OUT" || event === "PASSWORD_RECOVERY") authEpoch.current++;
      if (event === "SIGNED_OUT") {
        setRole(null);
        setProfile(null);
        setPasswordForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
        setScreen("login");
      }
      if (event === "PASSWORD_RECOVERY") {
        setRole(null);
        setProfile(null);
        setPasswordOutcome(null);
        setPasswordError("");
        setPasswordMessage("");
        setPasswordForm({
          currentPassword: "",
          newPassword: "",
          confirmPassword: "",
        });
        setScreen("change-password");
      }
    });

    return () => {
      subscription?.unsubscribe();
    };
  }, []);

  const handlePasswordResetRequest = async () => {
    setLoginError("");

    const resetEmail = email.trim();

    if (!resetEmail) {
      setLoginError("Enter your email address first.");
      return;
    }

    setLoading(true);

    try {
      const redirectTo = resolveRecoveryRedirect(window.location.origin, import.meta.env.VITE_PASSWORD_RESET_REDIRECT_URL);
      if (!redirectTo) throw new Error("Password recovery is unavailable at this address. Open the approved REFLINK website and try again.");
      const { error } =
        await supabase.auth.resetPasswordForEmail(
          resetEmail,
          {
            redirectTo,
          }
        );

      if (error) throw error;

      setLoginError(
        "If an account exists for this email, a password reset link has been sent."
      );
    } catch (error) {
      console.error("PASSWORD RESET REQUEST ERROR:", error);
      setLoginError(
        error?.message || "Unable to send the password reset email."
      );
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    if (passwordChangeInFlight.current || passwordChangeLocked) return;
    setPasswordError("");
    setPasswordMessage("");

    const newPassword = passwordForm.newPassword;
    const confirmPassword = passwordForm.confirmPassword;

    if (!newPassword || !confirmPassword) {
      setPasswordError("Enter and confirm your new password.");
      return;
    }

    if (newPassword.length < 8) {
      setPasswordError(
        "Your new password must be at least 8 characters long."
      );
      return;
    }

    const passwordPolicy =
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

    if (!passwordPolicy.test(newPassword)) {
      setPasswordError(
        "Password must contain at least one lowercase letter, one uppercase letter, one number, and one special character."
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError("The new passwords do not match.");
      return;
    }

    passwordChangeInFlight.current = true;
    setPasswordSaving(true);
    try {
      const mode = resolvePasswordChangeMode(
        import.meta.env.VITE_SUPABASE_URL,
        import.meta.env.VITE_PASSWORD_CHANGE_MODE
      );
      const result = await changeAccountPassword(supabase, newPassword, mode);
      setPasswordOutcome(result.status);
      if (result.status === "confirmed") {
        setProfile((previous) => previous?.id === result.userId
          ? { ...previous, must_change_password: false } : null);
        setPasswordMessage("Password and account status confirmed. Sign out, then sign in with your new password.");
      } else if (result.status === "account_pending") {
        setPasswordError("Your password changed, but account access could not be confirmed. Do not submit another password change. Sign out and sign in with the new password; contact an administrator if access remains blocked.");
      } else if (result.status === "unknown") {
        setPasswordError("The password-change outcome could not be confirmed. Do not retry here. Sign out and verify your new password, or use password recovery.");
      } else {
        setPasswordError("Password change was not started. Check your connection and sign-in session. If this continues, contact an administrator.");
      }
    } finally {
      setPasswordForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
      passwordChangeInFlight.current = false;
      setPasswordSaving(false);
    }
  };

  const openLogin = () => {
    setScreen("login");
  };

  /*
 * Role selection is intentionally removed.
 *
 * REFLINK determines the user's workspace from
 * the authenticated Supabase profile.
 *
 * Users cannot manually switch their role.
 */

  const logout = async () => {
  authEpoch.current++;
  setLoading(true);

  try {
    await supabase.auth.signOut();
  } finally {
    setRole(null);
    setProfile(null);
    setDashboardView("overview");
    setDashboardFilter("all");
    setEmail("");
    setPassword("");
    setLoginError("");
    setScreen("home");
    setLoading(false);
  }
};

  return (
    <div className="app app-v24">

      {/* =====================================================
          HOME PAGE
          ===================================================== */}

      {screen === "home" && (
  <>
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark"><img src="/reflink-symbol.png" alt="" width="36" height="36" /></div>

        <div>
          <h1>REFLINK</h1>
          <p>Connected Referral Care</p>
        </div>
      </div>

      <nav className="home-nav">
        <LanguageSwitcher {...language} />
        <button
          type="button"
          onClick={() =>
            document
              .getElementById("how-it-works")
              ?.scrollIntoView({ behavior: "smooth" })
          }
        >
          {t("howItWorks")}
        </button>

        <button
          type="button"
          onClick={() =>
            document
              .getElementById("platform")
              ?.scrollIntoView({ behavior: "smooth" })
          }
        >
          {t("platform")}
        </button>

        <button
          type="button"
          onClick={openLogin}
          className="login-button"
        >
          {t("signIn")}
        </button>
      </nav>
    </header>

    <main className="home-page">

      {/* ================= HERO ================= */}

      <section className="hero redesigned-hero">
        <div className="hero-content">

          <p className="home-region">Yobe State · Healthcare referral network</p>
          <h2>{language.lang === "ha" ? t("hero") : "Coordinate referrals. Continue patient care."}</h2>
          <p className="hero-text">{language.lang === "ha" ? "Shiga don aika takardar tura mara lafiya, tabbatar da isowa ko bayar da rahoto." : "Sign in to send a referral, confirm a patient’s arrival or return clinical feedback to the referring facility."}</p>
          <div className="hero-actions">
            <button
              type="button"
              className="primary-button hero-primary"
              onClick={openLogin}
            >
              {t("access")}
              <span>→</span>
            </button>

            <button
              type="button"
              className="secondary-button hero-secondary"
              onClick={() =>
                document
                  .getElementById("how-it-works")
                  ?.scrollIntoView({ behavior: "smooth" })
              }
            >
              {t("howItWorks")}
            </button>
          </div>

          </div>
        <aside className="handover-guide">
          <h3>{language.lang === "ha" ? "Matakan tura mara lafiya" : "Referral handover"}</h3>
          <ol>{(language.lang === "ha" ? [
            ["Cibiyar farko","A rubuta dalilin tura mara lafiya da inda za a tura shi."],
            ["Asibitin da zai karɓa","A tabbatar da karɓar saƙo da isowar mara lafiya."],
            ["Bibiyar mara lafiya","A mayar da rahoto ga cibiyar farko don ci gaba da kulawa."]
          ] : [
            ["Referring team","Record the reason, urgency and destination."],
            ["Receiving team","Acknowledge the referral and confirm arrival."],
            ["Follow-up","Return clinical feedback so the referring team can plan the next visit."]
          ]).map(([title,detail]) => <li key={title}><strong>{title}</strong><p>{detail}</p></li>)}</ol>
        </aside>
      </section>


      {/* ================= HOW IT WORKS ================= */}

      <section
        id="how-it-works"
        className="content-section"
      >
        <div className="section-heading">
          <h2>
            From referral to follow-up
          </h2>

          <p>
            REFLINK creates a connected workflow between the
            referring facility, receiving facility, and clinical
            team.
          </p>
        </div>

        <div className="steps-grid">

          <div className="step-card">
            <span className="step-number" aria-hidden="true">1</span>
            <h3>Create Referral</h3>
            <p>
              Capture essential patient and clinical information
              and securely send the referral to an appropriate
              receiving facility.
            </p>
          </div>

          <div className="step-card">
            <span className="step-number" aria-hidden="true">2</span>
            <h3>Track Referral</h3>
            <p>
              Follow the referral status from the moment it is
              sent until the receiving facility acknowledges it.
            </p>
          </div>

          <div className="step-card">
            <span className="step-number" aria-hidden="true">3</span>
            <h3>Confirm Arrival</h3>
            <p>
              Receiving facilities can acknowledge arrival and
              update the patient's referral status.
            </p>
          </div>

          <div className="step-card">
            <span className="step-number" aria-hidden="true">4</span>
            <h3>Close the Loop</h3>
            <p>
              Clinical feedback and outcome information return
              to the referring facility.
            </p>
          </div>

        </div>
      </section>


      {/* ================= PLATFORM ================= */}

      <section
        id="platform"
        className="platform-section"
      >
        <div className="platform-copy">

          <h2>
            One platform.
            <br />
            One referral journey.
          </h2>

          <p>
            REFLINK connects the different stages of referral
            coordination into a single digital workflow.
          </p>

          <div className="platform-list">

            <div>
              <span>01</span>
              <div>
                <strong>PHC Referral Management</strong>
                <p>
                  Create and monitor outgoing referrals from
                  primary healthcare facilities.
                </p>
              </div>
            </div>

            <div>
              <span>02</span>
              <div>
                <strong>Receiving Facility Coordination</strong>
                <p>
                  Receive, acknowledge and manage incoming
                  referrals.
                </p>
              </div>
            </div>

            <div>
              <span>03</span>
              <div>
                <strong>Clinical Continuity</strong>
                <p>
                  Maintain communication and feedback after
                  referral.
                </p>
              </div>
            </div>

          </div>

        </div>

        <aside className="handover-guide">
          <h3>When the connection drops</h3>
          <p>Keep the referral form open. On a private device, save an encrypted draft or print the draft for handover.</p>
          <p>Drafts expire after 24 hours. Small attachments can be saved within the device storage limit; keep original documents. Reconnect, check the referral list and submit any unsent referral.</p>
        </aside>
      </section>


      {/* ================= CTA ================= */}

      <section className="final-cta">

        <div>
          <h2>
            Staff access
          </h2>

          <p>
            Sign in with your registered facility email.
          </p>
        </div>

        <button
          type="button"
          className="cta-button"
          onClick={openLogin}
        >
          Access REFLINK
          <span>→</span>
        </button>

      </section>

    </main>


    {/* ================= FOOTER ================= */}

    <footer className="modern-footer">

      <div className="footer-brand">

        <div className="brand">
          <div className="brand-mark"><img src="/reflink-symbol.png" alt="" width="36" height="36" /></div>

          <div>
            <h1>REFLINK</h1>
            <p>Connected Referral Care</p>
          </div>
        </div>

        <p>
          Digital closed-loop referral coordination
          for connected healthcare delivery.
        </p>

      </div>

      <div className="footer-links">

        <div>
          <strong>Platform</strong>
          <span>Digital Referrals</span>
          <span>Referral Tracking</span>
          <span>Clinical Feedback</span>
        </div>

        <div>
          <strong>Access</strong>
          <button type="button" onClick={openLogin}>
            Sign In
          </button>
        </div>

      </div>

      <div className="footer-bottom">
        <span>
          © {new Date().getFullYear()} REFLINK
        </span>

        <span>
          Digital Closed-Loop Referral System
        </span>
      </div>

    </footer>
  </>
)}

      {/* =====================================================
          LOGIN
          ===================================================== */}

      {screen === "login" && (
        <div className="login-page staff-entry">
          <aside className="staff-context">
            <span>REFLINK / Yobe State</span>
            <h2>{language.lang === "ha" ? "Tura mara lafiya" : "Patient referrals"}</h2>
            <p>{language.lang === "ha" ? "Bayan ka shiga, ka tabbatar da sunan cibiyar ka." : "After signing in, check your facility name before opening a referral."}</p>
          </aside>
          <form className="login-card staff-sign-in" onSubmit={(event) => { event.preventDefault(); handleSignIn(); }}>

            <img className="official-login-logo" src="/reflink-logo.png" width="192" height="64" alt="REFLINK" />

            <h2>Staff sign-in</h2>

            <p>
              Enter your registered staff email and password.
            </p>

            <label htmlFor="staff-email">
              Email Address
            </label>

            <input
              id="staff-email" autoComplete="username" type="email"
              placeholder="name@facility.org"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />

            <label htmlFor="staff-password">
              Password
            </label>

            <input
              id="staff-password" autoComplete="current-password" type="password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />

            <button
              type="submit"
              className="primary-button full-width"
              disabled={loading}
            >
              {loading ? "Signing in..." : "Sign In"}
            </button>

            {loginError && (
              <p className="login-error" role="alert">
                {loginError}
              </p>
            )}

            <button
              type="button"
              className="text-button"
              onClick={handlePasswordResetRequest}
              disabled={loading}
            >
              Forgot password?
            </button>

            <button
              type="button"
              className="back-button" data-leave-clinical-workspace
              onClick={() => setScreen("home")}
            >
              ← Back to home
            </button>

          </form>

        </div>
      )}


      {/* =====================================================
          CHANGE PASSWORD
          ===================================================== */}

      {screen === "change-password" && (
        <div className="login-page password-page">
          <div className="login-card password-card">
            <img className="official-login-logo" src="/reflink-logo.png" width="192" height="64" alt="REFLINK" />

            <span className="eyebrow">
              ACCOUNT SECURITY
            </span>

            <h2>Change Password</h2>

            <p>
              Replace your temporary or current password with a
              secure password that only you know.
            </p>

            <form onSubmit={handlePasswordChange}>
              <label>New Password</label>

              <input
                type="password"
                disabled={passwordSaving || passwordChangeLocked}
                value={passwordForm.newPassword}
                onChange={(e) =>
                  setPasswordForm((previous) => ({
                    ...previous,
                    newPassword: e.target.value,
                  }))
                }
                placeholder="Enter a new password"
                autoComplete="new-password"
                minLength={8}
                required
              />

              <label>Confirm New Password</label>

              <input
                type="password"
                disabled={passwordSaving || passwordChangeLocked}
                value={passwordForm.confirmPassword}
                onChange={(e) =>
                  setPasswordForm((previous) => ({
                    ...previous,
                    confirmPassword: e.target.value,
                  }))
                }
                placeholder="Re-enter your new password"
                autoComplete="new-password"
                minLength={8}
                required
              />

              {passwordError && (
                <div className="login-error" role="alert">
                  {passwordError}
                </div>
              )}

              {passwordMessage && (
                <div className="success-message" role="status">
                  {passwordMessage}
                </div>
              )}

              <button
                type="submit"
                className="primary-button full-width"
                disabled={passwordSaving || passwordChangeLocked}
              >
                {passwordSaving
                  ? "Updating Password..."
                  : "Update Password"}
              </button>
            </form>

            <button
              type="button"
              className="back-button" data-leave-clinical-workspace
              disabled={passwordSaving}
              onClick={() => {
                if (profile?.must_change_password || passwordChangeLocked || !role) {
                  logout();
                  return;
                }
                setPasswordError("");
                setPasswordMessage("");
                setScreen("dashboard");
              }}
            >
              {profile?.must_change_password || passwordChangeLocked || !role ? "Sign Out" : "← Back"}
            </button>

            <p className="demo-note">
              Use a unique password of at least 8 characters.
            </p>
          </div>
        </div>
      )}

      {/* =====================================================
          DASHBOARD
          ===================================================== */}

      {screen === "dashboard" && (
        <div className="dashboard-page">

          <header className="dashboard-header">

            <div className="brand">

              <div className="brand-mark"><img src="/reflink-symbol.png" alt="" width="36" height="36" /></div>

              <div>
                <h1>REFLINK</h1>

                <p>
  {profile?.full_name
    ? `${profile.full_name} • ${role}`
    : role}
</p>
              </div>

            </div>

            <div className="dashboard-header-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  if (!confirmClinicalNavigation(window)) return;
                  setPasswordOutcome(null);
                  setPasswordError("");
                  setPasswordMessage("");
                  setPasswordForm({
                    currentPassword: "",
                    newPassword: "",
                    confirmPassword: "",
                  });
                  setScreen("change-password");
                }}
              >
                Change Password
              </button>

              <button
                type="button"
                className="logout-button" data-leave-clinical-workspace
                onClick={logout}
              >
                Sign Out
              </button>
            </div>

          </header>

          <main className={role === "Administrator" ? "dashboard admin-workspace" : "dashboard clinical-workspace"}>

            {role !== "Administrator" && <div className="dashboard-title">

              <div>

                <h2>{role} Dashboard</h2>

              </div>

            </div>}

            <WorkspaceLoadBoundary key={role}>
              <Suspense fallback={<p role="status">Loading REFLINK workspace…</p>}>
            {role === "PHC Staff" && (
              <PHCStaffDashboard
                onNewReferral={() => setScreen("new-referral")}
              />
            )}

            {role === "Receiving Facility" && (
              <ReceivingDashboard />
            )}

            {role === "Administrator" && (
              <AdministratorRoute>
                <AdminDashboard
                  profile={profile}
                  AnalyticsDashboard={AnalyticsDashboard}
                  AnalysisHub={AnalysisHub}
                  formatPatientAge={formatPatientAge}
                  getStatusLabel={getStatusLabel}
                />
              </AdministratorRoute>
            )}
              </Suspense>
            </WorkspaceLoadBoundary>

          </main>

        </div>
      )}

      {/* =====================================================
          NEW REFERRAL
          ===================================================== */}

      {screen === "new-referral" && (
        <div className="dashboard-page">

          <header className="dashboard-header">

            <div className="brand">

              <div className="brand-mark"><img src="/reflink-symbol.png" alt="" width="36" height="36" /></div>

              <div>
                <h1>REFLINK</h1>
                <p>PHC Staff</p>
              </div>

            </div>

            <button
              type="button"
              className="logout-button" data-leave-clinical-workspace
              onClick={logout}
            >
              Sign Out
            </button>

          </header>

          <main className="dashboard clinical-workspace referral-create-workspace">

            <WorkspaceLoadBoundary>
              <Suspense fallback={<p role="status">Loading referral form…</p>}>
                <NewReferralForm
                  ownerId={profile?.id}
                  referringFacilityId={profile?.facility_id}
                  onBack={() => setScreen("dashboard")}
                />
              </Suspense>
            </WorkspaceLoadBoundary>

          </main>

        </div>
      )}

    </div>
  );
}

/* =======================================================
   ADMINISTRATOR-ONLY ROUTE PROTECTION
   ======================================================= */

function AdministratorRoute({ children }) {
  const [checking, setChecking] = useState(true);
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const verifyAdministrator = async () => {
      setChecking(true);
      setAuthorized(false);

      try {
        // Always verify the currently authenticated Supabase user.
        // Do not trust only the React role state for administrator access.
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (userError || !user) {
          throw new Error(
            "Your session has expired. Please sign in again."
          );
        }

        // Read the role from the user's REFLINK profile.
        const { data: userProfile, error: profileError } =
          await supabase
            .from("profiles")
            .select("id, role")
            .eq("id", user.id)
            .maybeSingle();

        if (profileError) {
          throw profileError;
        }

        const normalizedRole = String(
          userProfile?.role || ""
        )
          .trim()
          .toLowerCase();

        if (!cancelled) {
          setAuthorized(
            normalizedRole === "administrator"
          );
          setChecking(false);
        }
      } catch (error) {
        console.error(
          "ADMINISTRATOR ROUTE CHECK ERROR:",
          error
        );

        if (!cancelled) {
          setAuthorized(false);
          setChecking(false);
        }
      }
    };

    verifyAdministrator();

    return () => {
      cancelled = true;
    };
  }, []);

  if (checking) {
    return (
      <div className="dashboard-card">
        <span className="eyebrow">
          ACCESS CONTROL
        </span>

        <h3>
          Verifying administrator access...
        </h3>

        <p>
          Please wait while REFLINK verifies your administrator permissions.
        </p>
      </div>
    );
  }

  if (!authorized) {
    return (
      <div className="dashboard-card">
        <span className="eyebrow">
          ACCESS DENIED
        </span>

        <h3>
          Administrator Access Required
        </h3>

        <p>
          You do not have permission to access the REFLINK Administration area.
        </p>

        <p>
          Your administrator permissions are verified directly against your REFLINK profile.
        </p>
      </div>
    );
  }

  return children;
}





export default App;

