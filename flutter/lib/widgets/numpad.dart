import 'package:material_ui/material_ui.dart';

/// On-screen numeric keypad for touchscreen POS terminals.
/// Used for entering monetary amounts (amount tendered, custom prices, etc.).
///
/// Example usage inside a bottom sheet:
/// ```dart
/// Numpad(
///   initialValue: total,
///   onConfirm: (value) { ... },
/// )
/// ```
class Numpad extends StatefulWidget {
  /// Pre-fills the display with this value.
  final double initialValue;

  /// Called when the user taps the confirm (✓) key.
  final ValueChanged<double> onConfirm;

  /// Optional label shown above the display (e.g. "Amount Tendered").
  final String? label;

  const Numpad({
    super.key,
    this.initialValue = 0,
    required this.onConfirm,
    this.label,
  });

  @override
  State<Numpad> createState() => _NumpadState();
}

class _NumpadState extends State<Numpad> {
  late String _input;

  @override
  void initState() {
    super.initState();
    // Start with the initial value pre-filled, but show it as a string
    // without trailing zero decimals so the user can edit naturally.
    final init = widget.initialValue;
    _input = init == init.truncateToDouble()
        ? init.toInt().toString()
        : init.toStringAsFixed(2);
  }

  double get _parsed => double.tryParse(_input) ?? 0;

  void _press(String key) {
    setState(() {
      switch (key) {
        case 'C':
          _input = '0';
        case '⌫':
          if (_input.length <= 1) {
            _input = '0';
          } else {
            _input = _input.substring(0, _input.length - 1);
          }
        case '.':
          if (!_input.contains('.')) _input += '.';
        default:
          if (_input == '0') {
            _input = key;
          } else {
            // Limit to 2 decimal places
            final dotIndex = _input.indexOf('.');
            if (dotIndex != -1 && _input.length - dotIndex > 2) return;
            _input += key;
          }
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    // Scrolls when the window is shorter than the keypad (desktop windows,
    // landscape phones) instead of overflowing.
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // Label
            if (widget.label != null) ...[
              Text(widget.label!,
                  style: Theme.of(context).textTheme.bodySmall),
              const SizedBox(height: 4),
            ],

            // Display
            Container(
              width: double.infinity,
              padding:
                  const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              decoration: BoxDecoration(
                color: Theme.of(context).colorScheme.surfaceContainerHighest,
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(
                'KSh $_input',
                textAlign: TextAlign.right,
                style: Theme.of(context).textTheme.headlineSmall,
              ),
            ),
            const SizedBox(height: 12),

            // Keys
            _NumpadGrid(onPress: _press),
            const SizedBox(height: 12),

            // Confirm
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                icon: const Icon(Icons.check),
                label: Text('Confirm  KSh ${_parsed.toStringAsFixed(2)}'),
                onPressed: () => widget.onConfirm(_parsed),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ── Grid ──────────────────────────────────────────────────────────────────────

class _NumpadGrid extends StatelessWidget {
  final ValueChanged<String> onPress;

  const _NumpadGrid({required this.onPress});

  static const _keys = [
    ['7', '8', '9'],
    ['4', '5', '6'],
    ['1', '2', '3'],
    ['.', '0', '⌫'],
    ['C'],
  ];

  @override
  Widget build(BuildContext context) {
    return Column(
      children: _keys.map((row) {
        return Row(
          children: row.map((key) {
            final isWide = row.length == 1;
            return Expanded(
              flex: isWide ? 3 : 1,
              child: Padding(
                padding: const EdgeInsets.all(4),
                child: _NumpadKey(
                  label: key,
                  onTap: () => onPress(key),
                  isDestructive: key == 'C' || key == '⌫',
                ),
              ),
            );
          }).toList(),
        );
      }).toList(),
    );
  }
}

class _NumpadKey extends StatelessWidget {
  final String label;
  final VoidCallback onTap;
  final bool isDestructive;

  const _NumpadKey({
    required this.label,
    required this.onTap,
    this.isDestructive = false,
  });

  @override
  Widget build(BuildContext context) {
    return Material(
      color: isDestructive
          ? Theme.of(context).colorScheme.errorContainer
          : Theme.of(context).colorScheme.surfaceContainerLow,
      borderRadius: BorderRadius.circular(8),
      child: InkWell(
        borderRadius: BorderRadius.circular(8),
        onTap: onTap,
        child: SizedBox(
          height: 56,
          child: Center(
            child: Text(
              label,
              style: Theme.of(context).textTheme.titleLarge!.copyWith(
                    color: isDestructive
                        ? Theme.of(context).colorScheme.error
                        : null,
                  ),
            ),
          ),
        ),
      ),
    );
  }
}
