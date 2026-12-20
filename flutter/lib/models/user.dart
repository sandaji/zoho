/// The signed-in user, as returned by the ERP's `/auth/login`.
class User {
  final String id; // UUID from the ERP
  final String username; // the login email
  final String? fullName;
  final String role; // primary role code, e.g. cashier | manager | admin
  final List<String> roles;
  final String? email;
  final String? branchId;
  final String? branchName;
  final List<String> permissions;

  const User({
    required this.id,
    required this.username,
    required this.role,
    this.roles = const [],
    this.fullName,
    this.email,
    this.branchId,
    this.branchName,
    this.permissions = const [],
  });

  static const _adminRoles = {'admin', 'super_admin', 'erp_admin'};

  /// Admins sell without a cashier session and may have no home branch.
  bool get isAdmin =>
      _adminRoles.contains(role) || roles.any(_adminRoles.contains);

  bool hasRole(String r) => role == r || roles.contains(r);

  /// Sales managers (who are not also sales reps) land on the overview
  /// dashboard, matching the web POS post-login redirect.
  bool get isSalesManagerOnly =>
      hasRole('sales_manager') && !hasRole('sales_rep');

  bool can(String permission) => isAdmin || permissions.contains(permission);

  /// Accepts the ERP shape (`name`, `branchId`, `permissions`) and the older
  /// Go-backend shape (`full_name`, `branch_id`) so a saved session from
  /// before the switch still restores.
  factory User.fromJson(Map<String, dynamic> json) {
    final email = json['email'] as String?;
    final branch = json['branch'];
    return User(
      id: json['id'] as String,
      username: (json['username'] as String?) ?? email ?? '',
      role: json['role'] as String? ?? 'cashier',
      roles: _strings(json['roles']),
      fullName: (json['name'] ?? json['full_name']) as String?,
      email: email,
      branchId: (json['branchId'] ?? json['branch_id']) as String?,
      branchName: branch is Map ? branch['name'] as String? : null,
      permissions: _strings(json['permissions']),
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'username': username,
        'role': role,
        'roles': roles,
        if (fullName != null) 'name': fullName,
        if (email != null) 'email': email,
        if (branchId != null) 'branchId': branchId,
        if (branchName != null) 'branch': {'name': branchName},
        'permissions': permissions,
      };

  static List<String> _strings(dynamic v) =>
      v is List ? v.whereType<String>().toList() : const [];
}
