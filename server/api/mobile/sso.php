<?php
declare(strict_types=1);

/**
 * Ouverture du site depuis l'application : lien à usage unique (90 s) -> session web -> page demandée.
 */
require_once __DIR__ . '/lib.php';

/** @var PDO $pdo */
$code = (string)($_GET['c'] ?? '');
$fail = static function (): never {
    header('Location: /login.php');
    exit;
};
if (!preg_match('/^[a-f0-9]{48}$/', $code)) $fail();

try {
    m_schema($pdo);
    $pdo->beginTransaction();
    $s = $pdo->prepare("SELECT * FROM mobile_sso WHERE code_hash=? AND used=0 AND expires_at > NOW() LIMIT 1 FOR UPDATE");
    $s->execute([hash('sha256', $code)]);
    $sso = $s->fetch(PDO::FETCH_ASSOC);
    if (!$sso) { $pdo->rollBack(); $fail(); }
    $pdo->prepare("UPDATE mobile_sso SET used=1 WHERE id=?")->execute([(int)$sso['id']]);
    $s = $pdo->prepare("SELECT * FROM mobile_tokens WHERE id=? AND revoked=0 AND expires_at > NOW()");
    $s->execute([(int)$sso['token_id']]);
    $tok = $s->fetch(PDO::FETCH_ASSOC);
    $pdo->commit();
    if (!$tok) $fail();
    $u = m_user($pdo, (int)$tok['user_id']);
    if (!$u || m_gate($pdo, $u) !== null) $fail();
} catch (Throwable $e) {
    error_log('[mobile sso] ' . $e->getMessage());
    $fail();
}

if (session_status() !== PHP_SESSION_ACTIVE) {
    $root = dirname(__DIR__, 2);
    if (is_file($root . '/core/session_bootstrap.php')) require_once $root . '/core/session_bootstrap.php';
    else { session_name('SECSESSID'); session_start(); }
}

// Nouvelle session propre pour ce compte (même variables que login.php)
foreach (['preauth_user_id', 'preauth_email', 'preauth_role', 'preauth_parrain_id', 'impersonating', 'impersonator_id', 'impersonator_role', 'needs_renewal'] as $k) {
    unset($_SESSION[$k]);
}
session_regenerate_id(true);
$_SESSION['user_id']      = (int)$u['id'];
$_SESSION['user_email']   = (string)$u['email'];
$_SESSION['email']        = (string)$u['email'];
$_SESSION['role']         = (string)($u['role'] ?? 'utilisateur');
$_SESSION['parrain_id']   = !empty($u['parent_id']) ? (int)$u['parent_id'] : (int)$u['id'];
$_SESSION['logged_in_at'] = time();
$_SESSION['mobile_app']   = 1;
// La 2FA validée dans l'application reste valable sur le site pendant sa fenêtre habituelle.
if (!empty($tok['twofa_at'])) {
    $_SESSION['twofa_verified_at']  = strtotime((string)$tok['twofa_at']);
    $_SESSION['twofa_verified_for'] = (int)$u['id'];
}

header('Location: /' . m_safe_path((string)$sso['path']));
exit;
