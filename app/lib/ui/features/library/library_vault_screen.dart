import 'dart:async';
import 'package:flutter/material.dart';
import '../../../data/models/daily_os_models.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

class LibraryVaultScreen extends StatefulWidget {
  const LibraryVaultScreen({
    super.key,
    required this.controller,
    required this.onJumpToDate,
  });

  final AppController controller;
  final ValueChanged<String> onJumpToDate;

  @override
  State<LibraryVaultScreen> createState() => _LibraryVaultScreenState();
}

class _LibraryVaultScreenState extends State<LibraryVaultScreen> {
  String _tab = 'library'; // library | vault
  String _statusFilter = 'all';
  String _selectedTag = '';
  final _searchCtrl = TextEditingController();

  List<LibraryItem> _library = [];
  List<VaultNote> _notes = [];
  List<ScratchpadArchiveEntry> _scratchpads = [];
  List<String> _allTags = [];
  bool _loading = true;
  int _loadedRev = -1;

  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_onControllerChange);
    unawaited(_load());
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onControllerChange);
    _searchCtrl.dispose();
    super.dispose();
  }

  void _onControllerChange() {
    if (widget.controller.revision != _loadedRev) {
      unawaited(_load(silent: true));
    }
  }

  Future<void> _load({bool silent = false}) async {
    if (!silent) setState(() => _loading = true);
    try {
      final results = await Future.wait([
        widget.controller.repo.getLibrary(status: _statusFilter),
        widget.controller.repo.getVault(
          query: _searchCtrl.text.trim().isEmpty ? null : _searchCtrl.text.trim(),
          tag: _selectedTag.isEmpty ? null : _selectedTag,
        ),
      ]);
      if (!mounted) return;
      final lib = results[0] as List<LibraryItem>;
      final vault = results[1] as ({
        List<VaultNote> notes,
        List<ScratchpadArchiveEntry> scratchpads,
        List<String> allTags,
      });
      _loadedRev = widget.controller.revision;
      setState(() {
        _library = lib;
        _notes = vault.notes;
        _scratchpads = vault.scratchpads;
        _allTags = vault.allTags;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _addLibraryDialog() async {
    final titleCtrl = TextEditingController();
    final authorCtrl = TextEditingController();
    final totalCtrl = TextEditingController();
    var type = 'book';
    var unit = 'pages';

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModal) => AlertDialog(
          title: Text('Add to Library', style: OsTheme.display(ctx, size: 16)),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              CarvedWell(
                child: TextField(
                  controller: titleCtrl,
                  autofocus: true,
                  decoration: const InputDecoration(border: InputBorder.none, isDense: true, hintText: 'Title'),
                ),
              ),
              const SizedBox(height: 8),
              CarvedWell(
                child: TextField(
                  controller: authorCtrl,
                  decoration: const InputDecoration(border: InputBorder.none, isDense: true, hintText: 'Author / Source'),
                ),
              ),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                initialValue: type,
                decoration: const InputDecoration(border: InputBorder.none, isDense: true),
                items: const [
                  DropdownMenuItem(value: 'book', child: Text('Book')),
                  DropdownMenuItem(value: 'webnovel', child: Text('Webnovel')),
                  DropdownMenuItem(value: 'article', child: Text('Article')),
                  DropdownMenuItem(value: 'media', child: Text('Media')),
                ],
                onChanged: (v) {
                  setModal(() {
                    type = v ?? 'book';
                    unit = switch (type) {
                      'webnovel' => 'chapters',
                      'article' => 'percent',
                      'media' => 'episodes',
                      _ => 'pages',
                    };
                  });
                },
              ),
              const SizedBox(height: 8),
              CarvedWell(
                child: TextField(
                  controller: totalCtrl,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    border: InputBorder.none,
                    isDense: true,
                    hintText: 'Total $unit (optional)',
                  ),
                ),
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            PrimarySilverButton(label: 'Save', compact: true, onPressed: () => Navigator.pop(ctx, true)),
          ],
        ),
      ),
    );

    if (ok == true && titleCtrl.text.trim().isNotEmpty) {
      final total = int.tryParse(totalCtrl.text.trim());
      await widget.controller.repo.createLibraryItem({
        'title': titleCtrl.text.trim(),
        'author': authorCtrl.text.trim(),
        'type': type,
        'status': 'reading',
        'progressTotal': (total != null && total > 0) ? total : null,
        'progressUnit': unit,
        'url': null,
      });
      await _load(silent: true);
    }
  }

  Future<void> _addNoteDialog() async {
    final titleCtrl = TextEditingController();
    final contentCtrl = TextEditingController();
    final tagsCtrl = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('New Vault Note', style: OsTheme.display(ctx, size: 16)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            CarvedWell(
              child: TextField(
                controller: titleCtrl,
                autofocus: true,
                decoration: const InputDecoration(border: InputBorder.none, isDense: true, hintText: 'Note title'),
              ),
            ),
            const SizedBox(height: 8),
            CarvedWell(
              child: TextField(
                controller: contentCtrl,
                maxLines: 3,
                decoration: const InputDecoration(border: InputBorder.none, isDense: true, hintText: 'Markdown content...'),
              ),
            ),
            const SizedBox(height: 8),
            CarvedWell(
              child: TextField(
                controller: tagsCtrl,
                decoration: const InputDecoration(border: InputBorder.none, isDense: true, hintText: 'tags (comma separated)'),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          PrimarySilverButton(label: 'Save', compact: true, onPressed: () => Navigator.pop(ctx, true)),
        ],
      ),
    );

    if (ok == true && titleCtrl.text.trim().isNotEmpty) {
      final tags = tagsCtrl.text
          .split(RegExp(r'[,\s]+'))
          .map((t) => t.replaceFirst(RegExp(r'^#'), '').trim())
          .where((t) => t.isNotEmpty)
          .toList();
      await widget.controller.repo.createVaultNote({
        'title': titleCtrl.text.trim(),
        'contentMd': contentCtrl.text.trim(),
        'tags': tags,
        'pinned': false,
      });
      await _load(silent: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);

    return RefreshIndicator(
      color: p.signal,
      backgroundColor: p.tileRaisedBottom,
      onRefresh: () => _load(silent: true),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 110),
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const SectionMonoLabel('Knowledge & Media'),
                  const SizedBox(height: 2),
                  Text('Library & Vault', style: OsTheme.display(context, size: 20)),
                ],
              ),
              PrimarySilverButton(
                label: _tab == 'library' ? 'Add Item' : 'New Note',
                icon: Icons.add_rounded,
                compact: true,
                onPressed: _tab == 'library' ? _addLibraryDialog : _addNoteDialog,
              ),
            ],
          ),
          const SizedBox(height: 14),

          // Segmented Tab Switcher
          CarvedWell(
            padding: const EdgeInsets.all(4),
            child: Row(
              children: [
                for (final t in const [('library', 'Library'), ('vault', 'Idea & Link Vault')])
                  Expanded(
                    child: GestureDetector(
                      onTap: () => setState(() => _tab = t.$1),
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 140),
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: _tab == t.$1 ? p.insetActive : Colors.transparent,
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(
                            color: _tab == t.$1 ? p.borderStrong : Colors.transparent,
                          ),
                        ),
                        child: Text(
                          t.$2,
                          style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: _tab == t.$1 ? FontWeight.w600 : FontWeight.w400,
                            color: _tab == t.$1 ? p.ink : p.inkMuted,
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 14),

          if (_loading)
            const Padding(
              padding: EdgeInsets.all(40),
              child: Center(child: CircularProgressIndicator(strokeWidth: 1.8)),
            )
          else if (_tab == 'library')
            _buildLibrary(context, p)
          else
            _buildVault(context, p),
        ],
      ),
    );
  }

  Widget _buildLibrary(BuildContext context, OsPalette p) {
    final date = widget.controller.currentDate;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: const [
              ('all', 'All'),
              ('reading', 'Reading'),
              ('completed', 'Completed'),
              ('queued', 'Queued'),
              ('dropped', 'Dropped'),
            ].map((f) {
              final active = _statusFilter == f.$1;
              return Padding(
                padding: const EdgeInsets.only(right: 6),
                child: GestureDetector(
                  onTap: () {
                    setState(() => _statusFilter = f.$1);
                    unawaited(_load(silent: true));
                  },
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
                    decoration: BoxDecoration(
                      color: active ? p.insetActive : p.wellBg,
                      borderRadius: BorderRadius.circular(9),
                      border: Border.all(color: active ? p.borderStrong : p.border),
                    ),
                    child: Text(
                      f.$2,
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: active ? FontWeight.w600 : FontWeight.w400,
                        color: active ? p.ink : p.inkMuted,
                      ),
                    ),
                  ),
                ),
              );
            }).toList(),
          ),
        ),
        const SizedBox(height: 14),

        if (_library.isEmpty)
          ObsidianCard(
            variant: ObsidianSurfaceVariant.quiet,
            child: Center(
              child: Text('No items match this filter.', style: TextStyle(fontSize: 12.5, color: p.inkDim)),
            ),
          )
        else
          for (final item in _library)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: ObsidianCard(
                variant: item.status == 'reading'
                    ? ObsidianSurfaceVariant.raised
                    : item.status == 'completed'
                        ? ObsidianSurfaceVariant.quiet
                        : ObsidianSurfaceVariant.standard,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        CarvedWell(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          child: Text(
                            item.type.toUpperCase(),
                            style: OsTheme.mono(context, size: 10, color: p.inkMuted),
                          ),
                        ),
                        Text(
                          item.status,
                          style: OsTheme.mono(context, size: 11, color: p.inkDim),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(item.title, style: OsTheme.display(context, size: 15.5)),
                    if (item.author.isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(item.author, style: TextStyle(fontSize: 12.5, color: p.inkMuted)),
                    ],
                    const SizedBox(height: 12),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          '${item.progressCurrent}${item.progressTotal != null ? ' / ${item.progressTotal}' : ''} ${item.progressUnit}',
                          style: OsTheme.mono(context, size: 12, color: p.ink),
                        ),
                        if (item.progressTotal != null && item.progressTotal! > 0)
                          Text(
                            '${((item.progressCurrent / item.progressTotal!) * 100).clamp(0, 100).round()}%',
                            style: OsTheme.mono(context, size: 11, color: p.inkSecondary),
                          ),
                      ],
                    ),
                    if (item.progressTotal != null && item.progressTotal! > 0) ...[
                      const SizedBox(height: 6),
                      MonochromeProgressBar(
                        value: (item.progressCurrent / item.progressTotal!).clamp(0.0, 1.0),
                        height: 5,
                      ),
                    ],
                    const SizedBox(height: 12),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          children: [
                            ShadowRowCard(
                              highlighted: true,
                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                              onTap: () async {
                                await widget.controller.repo.updateLibraryProgress(item.id, {'delta': 1, 'date': date});
                                widget.controller.bumpRevision();
                                await _load(silent: true);
                              },
                              child: Text('+1', style: OsTheme.mono(context, size: 12, color: p.ink)),
                            ),
                            const SizedBox(width: 8),
                            CarvedWell(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              onTap: () async {
                                await widget.controller.repo.updateLibraryProgress(item.id, {'delta': 10, 'date': date});
                                widget.controller.bumpRevision();
                                await _load(silent: true);
                              },
                              child: Text('+10', style: OsTheme.mono(context, size: 12, color: p.inkMuted)),
                            ),
                          ],
                        ),
                        Row(
                          children: [
                            for (var star = 1; star <= 5; star++)
                              GestureDetector(
                                onTap: () async {
                                  await widget.controller.repo.updateLibraryItem(item.id, {
                                    'rating': item.rating == star ? null : star,
                                  });
                                  await _load(silent: true);
                                },
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(horizontal: 2),
                                  child: Icon(
                                    (item.rating ?? 0) >= star ? Icons.star_rounded : Icons.star_border_rounded,
                                    size: 16,
                                    color: (item.rating ?? 0) >= star ? p.signal : p.inkDim,
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
      ],
    );
  }

  Widget _buildVault(BuildContext context, OsPalette p) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        CarvedWell(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          child: Row(
            children: [
              Icon(Icons.search_rounded, size: 17, color: p.inkDim),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _searchCtrl,
                  style: TextStyle(fontSize: 13.5, color: p.ink),
                  decoration: InputDecoration(
                    border: InputBorder.none,
                    isDense: true,
                    hintText: 'Search Vault & past Scratchpads...',
                    hintStyle: TextStyle(fontSize: 13.5, color: p.inkDim),
                  ),
                  onSubmitted: (_) => _load(silent: true),
                ),
              ),
              if (_searchCtrl.text.isNotEmpty)
                GestureDetector(
                  onTap: () {
                    _searchCtrl.clear();
                    unawaited(_load(silent: true));
                  },
                  child: Text('Clear', style: OsTheme.mono(context, size: 11, color: p.inkMuted)),
                ),
            ],
          ),
        ),
        if (_allTags.isNotEmpty) ...[
          const SizedBox(height: 10),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                _tagChip(context, '', 'All Tags', p),
                for (final t in _allTags) _tagChip(context, t, '#$t', p),
              ],
            ),
          ),
        ],
        const SizedBox(height: 14),
        SectionMonoLabel('Vault Notes (${_notes.length})'),
        const SizedBox(height: 10),
        if (_notes.isEmpty)
          ObsidianCard(
            variant: ObsidianSurfaceVariant.quiet,
            child: Center(child: Text('No matching notes.', style: TextStyle(fontSize: 12.5, color: p.inkDim))),
          )
        else
          for (final n in _notes)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: ObsidianCard(
                variant: n.pinned ? ObsidianSurfaceVariant.raised : ObsidianSurfaceVariant.standard,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(child: Text(n.title, style: OsTheme.display(context, size: 15))),
                        Row(
                          children: [
                            GestureDetector(
                              onTap: () async {
                                await widget.controller.repo.updateVaultNote(n.id, {'pinned': !n.pinned});
                                await _load(silent: true);
                              },
                              child: Icon(
                                n.pinned ? Icons.push_pin_rounded : Icons.push_pin_outlined,
                                size: 16,
                                color: n.pinned ? p.ink : p.inkDim,
                              ),
                            ),
                            const SizedBox(width: 10),
                            GestureDetector(
                              onTap: () async {
                                await widget.controller.repo.deleteVaultNote(n.id);
                                await _load(silent: true);
                              },
                              child: Icon(Icons.delete_outline_rounded, size: 16, color: p.inkDim),
                            ),
                          ],
                        ),
                      ],
                    ),
                    if (n.contentMd.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Text(
                        n.contentMd,
                        maxLines: 4,
                        overflow: TextOverflow.ellipsis,
                        style: OsTheme.mono(context, size: 12, color: p.inkMuted),
                      ),
                    ],
                    if (n.tags.isNotEmpty) ...[
                      const SizedBox(height: 10),
                      Wrap(
                        spacing: 6,
                        children: n.tags
                            .map((t) => CarvedWell(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                  child: Text('#$t', style: OsTheme.mono(context, size: 10.5, color: p.inkMuted)),
                                ))
                            .toList(),
                      ),
                    ],
                  ],
                ),
              ),
            ),
        if (_selectedTag.isEmpty && _scratchpads.isNotEmpty) ...[
          const SizedBox(height: 8),
          SectionMonoLabel('Daily Scratchpad Archive (${_scratchpads.length})'),
          const SizedBox(height: 10),
          for (final s in _scratchpads)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: ObsidianCard(
                variant: ObsidianSurfaceVariant.quiet,
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(s.date, style: OsTheme.mono(context, size: 12, weight: FontWeight.w600)),
                        CarvedWell(
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                          onTap: () => widget.onJumpToDate(s.date),
                          child: Text('Open Day ↗', style: OsTheme.mono(context, size: 10.5, color: p.inkMuted)),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      s.scratchpadMd,
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                      style: OsTheme.mono(context, size: 12, color: p.inkMuted),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ],
    );
  }

  Widget _tagChip(BuildContext context, String value, String label, OsPalette p) {
    final active = _selectedTag == value;
    return Padding(
      padding: const EdgeInsets.only(right: 6),
      child: GestureDetector(
        onTap: () {
          setState(() => _selectedTag = active && value.isNotEmpty ? '' : value);
          unawaited(_load(silent: true));
        },
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
          decoration: BoxDecoration(
            color: active ? p.insetActive : p.wellBg,
            borderRadius: BorderRadius.circular(999),
            border: Border.all(color: active ? p.borderStrong : p.border),
          ),
          child: Text(label, style: OsTheme.mono(context, size: 11, color: active ? p.ink : p.inkMuted)),
        ),
      ),
    );
  }
}
