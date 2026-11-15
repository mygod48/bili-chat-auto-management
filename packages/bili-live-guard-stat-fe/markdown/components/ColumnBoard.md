# ColumnBoard

监控页按列用 Ant Design `Splitter` 排布。先左右分列，列与列之间的边界可以拖。每一列再上下分成多张卡片，同一列里的卡片一样宽，卡片之间的边界也可以拖。页面外壳和 Splitter 都按窗口高度拉伸，默认每一列的卡片合起来占满窗口高度，而不是只跟内容一样高。用户拖过之后，列宽和卡片高度按百分比写进 `localStorage` 键 `bili-live-guard-stat-fe.board`，键名是卡片和列的固定名字。
