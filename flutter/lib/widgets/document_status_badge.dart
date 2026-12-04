import 'package:flutter/material.dart';

/// A small coloured chip that represents a document's status.
/// Works for quotations (active/pending/expired) and invoices (draft/verified/paid/cancelled).
class DocumentStatusBadge extends StatelessWidget {
  final String status;

  const DocumentStatusBadge({super.key, required this.status});

  @override
  Widget build(BuildContext context) {
    final (color, label) = _resolve(status.toLowerCase());

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.15),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: color.withValues(alpha: 0.4)),
      ),
      child: Text(
        label,
        style: TextStyle(
          color: color,
          fontSize: 11,
          fontWeight: FontWeight.w600,
          letterSpacing: 0.3,
        ),
      ),
    );
  }

  static (Color, String) _resolve(String status) {
    switch (status) {
      case 'active':
        return (Colors.green.shade700, 'Active');
      case 'pending':
        return (Colors.orange.shade700, 'Pending');
      case 'expired':
        return (Colors.red.shade700, 'Expired');
      case 'draft':
        return (Colors.grey.shade600, 'Draft');
      case 'verified':
        return (Colors.blue.shade700, 'Verified');
      case 'partially_paid':
        return (Colors.amber.shade800, 'Part paid');
      case 'paid':
        return (Colors.green.shade700, 'Paid');
      case 'cancelled':
        return (Colors.red.shade700, 'Cancelled');
      case 'approved':
        return (Colors.green.shade700, 'Approved');
      case 'rejected':
        return (Colors.red.shade700, 'Rejected');
      default:
        return (Colors.grey.shade600, status);
    }
  }
}
