class User {
  final String id;       // UUID from Go backend
  final String username;
  final String? fullName;
  final String role;     // admin | cashier | manager
  final String? email;
  final String? branchId;

  const User({
    required this.id,
    required this.username,
    required this.role,
    this.fullName,
    this.email,
    this.branchId,
  });

  factory User.fromJson(Map<String, dynamic> json) => User(
        id: json['id'] as String,
        // backend returns "username" = email value; fall back to email field
        username: (json['username'] as String?) ??
            (json['email'] as String?) ??
            '',
        role: json['role'] as String? ?? 'cashier',
        fullName: json['full_name'] as String?,
        email: json['email'] as String?,
        branchId: json['branch_id'] as String?,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'username': username,
        'role': role,
        if (fullName != null) 'full_name': fullName,
        if (email != null) 'email': email,
        if (branchId != null) 'branch_id': branchId,
      };
}
