import 'package:flutter/material.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../settings/settings_screen.dart';

class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key, required this.controller});

  final AppController controller;

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  String _mode = 'signin'; // signin | signup
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  bool _busy = false;
  String? _errorMsg;
  String? _infoMsg;

  @override
  void dispose() {
    _emailCtrl.dispose();
    _passCtrl.dispose();
    super.dispose();
  }

  Future<void> _googleSignIn() async {
    setState(() {
      _busy = true;
      _errorMsg = null;
      _infoMsg = null;
    });
    try {
      await widget.controller.signInWithGoogle();
    } catch (e) {
      if (mounted) setState(() => _errorMsg = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitEmail() async {
    final email = _emailCtrl.text.trim();
    final pass = _passCtrl.text;
    if (email.isEmpty || pass.length < 6) {
      setState(() => _errorMsg = 'Enter a valid email and 6+ character password.');
      return;
    }
    setState(() {
      _busy = true;
      _errorMsg = null;
      _infoMsg = null;
    });
    try {
      if (_mode == 'signin') {
        await widget.controller.signInWithEmail(email, pass);
      } else {
        final signedIn = await widget.controller.signUpWithEmail(email, pass);
        if (!signedIn && mounted) {
          setState(() => _infoMsg = 'Check your inbox to confirm your email, then sign in.');
        }
      }
    } catch (e) {
      if (mounted) setState(() => _errorMsg = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 380),
              child: ObsidianCard(
                variant: ObsidianSurfaceVariant.raised,
                padding: const EdgeInsets.all(24),
                radius: 20,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Center(
                      child: Container(
                        width: 38,
                        height: 38,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: p.tileRaisedTop,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: p.borderStrong),
                        ),
                        child: Container(
                          width: 7,
                          height: 16,
                          decoration: BoxDecoration(
                            color: p.signal,
                            borderRadius: BorderRadius.circular(2.5),
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 14),
                    Text(
                      'Daily OS',
                      textAlign: TextAlign.center,
                      style: OsTheme.display(context, size: 22),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Sign in to sync with your Vercel & Supabase workspace.',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 12.5, color: p.inkMuted),
                    ),
                    const SizedBox(height: 20),

                    // Google OAuth Primary CTA
                    PrimarySilverButton(
                      label: 'Continue with Google',
                      icon: Icons.g_mobiledata_rounded,
                      loading: _busy,
                      onPressed: _googleSignIn,
                    ),
                    const SizedBox(height: 18),

                    Row(
                      children: [
                        Expanded(child: Divider(color: p.border, height: 1)),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                          child: Text('OR EMAIL', style: OsTheme.mono(context, size: 10, color: p.inkDim)),
                        ),
                        Expanded(child: Divider(color: p.border, height: 1)),
                      ],
                    ),
                    const SizedBox(height: 16),

                    // Mode Toggle
                    CarvedWell(
                      padding: const EdgeInsets.all(3),
                      child: Row(
                        children: [
                          for (final m in const [('signin', 'Sign In'), ('signup', 'Create Account')])
                            Expanded(
                              child: GestureDetector(
                                onTap: () => setState(() {
                                  _mode = m.$1;
                                  _errorMsg = null;
                                  _infoMsg = null;
                                }),
                                child: Container(
                                  padding: const EdgeInsets.symmetric(vertical: 7),
                                  alignment: Alignment.center,
                                  decoration: BoxDecoration(
                                    color: _mode == m.$1 ? p.insetActive : Colors.transparent,
                                    borderRadius: BorderRadius.circular(7),
                                    border: Border.all(
                                      color: _mode == m.$1 ? p.borderStrong : Colors.transparent,
                                    ),
                                  ),
                                  child: Text(
                                    m.$2,
                                    style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: _mode == m.$1 ? FontWeight.w600 : FontWeight.w400,
                                      color: _mode == m.$1 ? p.ink : p.inkMuted,
                                    ),
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),

                    if (_errorMsg != null) ...[
                      const SizedBox(height: 12),
                      CarvedWell(
                        borderColor: p.borderStrong,
                        child: Text(_errorMsg!, style: TextStyle(fontSize: 12, color: p.ink)),
                      ),
                    ],
                    if (_infoMsg != null) ...[
                      const SizedBox(height: 12),
                      CarvedWell(
                        borderColor: p.borderStrong,
                        child: Text(_infoMsg!, style: TextStyle(fontSize: 12, color: p.inkSecondary)),
                      ),
                    ],

                    const SizedBox(height: 14),
                    const SectionMonoLabel('Email'),
                    const SizedBox(height: 6),
                    CarvedWell(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                      child: TextField(
                        controller: _emailCtrl,
                        keyboardType: TextInputType.emailAddress,
                        autocorrect: false,
                        style: TextStyle(fontSize: 13.5, color: p.ink),
                        decoration: InputDecoration(
                          border: InputBorder.none,
                          isDense: true,
                          hintText: 'you@example.com',
                          hintStyle: TextStyle(fontSize: 13.5, color: p.inkDim),
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    const SectionMonoLabel('Password'),
                    const SizedBox(height: 6),
                    CarvedWell(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                      child: TextField(
                        controller: _passCtrl,
                        obscureText: true,
                        style: TextStyle(fontSize: 13.5, color: p.ink),
                        decoration: InputDecoration(
                          border: InputBorder.none,
                          isDense: true,
                          hintText: '••••••••',
                          hintStyle: TextStyle(fontSize: 13.5, color: p.inkDim),
                        ),
                        onSubmitted: (_) => _submitEmail(),
                      ),
                    ),
                    const SizedBox(height: 16),

                    ShadowRowCard(
                      highlighted: true,
                      onTap: _busy ? null : _submitEmail,
                      child: Center(
                        child: Text(
                          _busy
                              ? 'Authenticating...'
                              : _mode == 'signin'
                                  ? 'Sign In with Email'
                                  : 'Create Account',
                          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: p.ink),
                        ),
                      ),
                    ),
                    const SizedBox(height: 14),

                    Center(
                      child: GestureDetector(
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => SettingsScreen(controller: widget.controller),
                          ),
                        ),
                        child: Text(
                          'Configure Server URL',
                          style: OsTheme.mono(context, size: 11, color: p.inkDim),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
