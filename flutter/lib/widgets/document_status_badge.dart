import 'package:material_ui/material_ui.dart';

/// A small coloured chip that represents a document's status.
/// Works for quotations (active/pending/expired) and invoices (draft/verified/paid/cancelled).
class DocumentStatusBadge extends StatelessWidget {
  final String status;

  const DocumentStatusBadge({super.key, required this.status});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final (color, label) = _resolve(status.toLowerCase(), isDark);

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

  static (Color, String) _resolve(String status, bool isDark) {
    switch (status) {
      case 'active':
        return (
          isDark ? const Color(0xFF34D399) : Colors.green.shade700,
          'Active',
        );
      case 'pending':
        return (
          isDark ? const Color(0xFFFBBF24) : Colors.orange.shade700,
          'Pending',
        );
      case 'expired':
        return (
          isDark ? const Color(0xFFF87171) : Colors.red.shade700,
          'Expired',
        );
      case 'draft':
        return (
          isDark ? const Color(0xFF94A3B8) : Colors.grey.shade600,
          'Draft',
        );
      case 'verified':
        return (
          isDark ? const Color(0xFF60A5FA) : Colors.blue.shade700,
          'Verified',
        );
      case 'partially_paid':
        return (
          isDark ? const Color(0xFFFBBF24) : Colors.amber.shade800,
          'Part paid',
        );
      case 'paid':
        return (
          isDark ? const Color(0xFF34D399) : Colors.green.shade700,
          'Paid',
        );
      case 'cancelled':
        return (
          isDark ? const Color(0xFFF87171) : Colors.red.shade700,
          'Cancelled',
        );
      case 'approved':
        return (
          isDark ? const Color(0xFF34D399) : Colors.green.shade700,
          'Approved',
        );
      case 'rejected':
        return (
          isDark ? const Color(0xFFF87171) : Colors.red.shade700,
          'Rejected',
        );
      default:
        return (
          isDark ? const Color(0xFF94A3B8) : Colors.grey.shade600,
          status,
        );
    }
  }
}
