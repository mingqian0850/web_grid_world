# Grid World Visual Dataset Collector

一个 Grid World visual world model 数据采集项目。包含两个入口：

- `app.py`：启动网页端交互式采集器，适合试玩和少量人工数据。
- `generate_dataset.py`：Python 离线数据生成器，适合批量生成训练数据。

## 功能

- 通过 `w * h` 定义 Grid World 的宽度和高度，默认 `8 x 8`。
- 使用 `128 x 128` canvas 绘制 Grid World，红色格子表示 agent。
- 支持键盘方向键移动 agent。
- 角色不能穿过 Grid World 边界。
- 支持 Start/Stop Recording、Reset Episode、Download Dataset ZIP、Clear Dataset。
- 支持 Random Policy Recording 和 Collect Boundary Data。
- 每次动作保存为 visual transition：`obs_t.png + action -> obs_next.png`。

## 运行

需要 Python 3.10 或更新版本。

启动网页：

```bash
python app.py
```

然后在浏览器打开：

```text
http://127.0.0.1:8000
```

也可以指定端口：

```bash
python app.py --port 8080
```

## Python 离线生成数据集

推荐用这个方式生成训练数据，效率比网页端高很多，并且不需要安装额外依赖。

生成默认数据集：

```bash
python generate_dataset.py --output dataset --episodes 100 --steps 50 --overwrite
```

生成带边界样本的数据集：

```bash
python generate_dataset.py --output dataset --episodes 100 --steps 50 --boundary-samples 25 --overwrite
```

常用参数：

- `--episodes`：随机策略 episode 数量，默认 `100`
- `--steps`：每个 episode 的 transition 数量，默认 `50`
- `--grid-width` / `--grid-height`：网格大小，默认 `8 x 8`
- `--image-size`：PNG 尺寸，默认 `128`
- `--boundary-samples`：每个边界方向额外采集多少条撞边界样本
- `--fixed-start`：每个 episode 都从中心开始；不加时默认随机初始位置
- `--seed`：随机种子
- `--overwrite`：覆盖已有输出目录

## 录制数据格式

开启录制后，系统会先保存当前 episode 的初始帧 `frames/epXXX_step000.png`。每次按方向键时按照下面顺序保存 transition：

1. 当前画面已经对应 `obs_t_path`
2. 读取动作前 `state_t`
2. 执行动作 `action`
3. 渲染新画面并保存为 `obs_next_path`
4. 读取动作后 `state_next`
5. 保存 `hit_boundary`

如果撞到边界，`state_next` 会等于 `state_t`，并且 `hit_boundary` 为 `true`。未开启录制时仍然可以移动 agent，但不会保存 transition 或 PNG。

网页端导出的 ZIP 或 Python 离线生成的文件夹结构如下：

```text
dataset/
├── metadata.json
└── frames/
    ├── ep000_step0000.png
    ├── ep000_step0001.png
    └── ep001_step0000.png
```

`metadata.json` 只保存图片路径，不保存 base64：

```json
{
  "metadata": {
    "task": "grid_world_visual_world_model",
    "description": "Visual transition dataset for learning obs_t + action_t -> obs_next.",
    "grid_size": [8, 8],
    "image_size": [128, 128],
    "actions": ["up", "down", "left", "right"],
    "record_type": "visual_transition",
    "state_format": "[x, y]",
    "observation_format": "png",
    "frame_dir": "frames"
  },
  "transitions": [
    {
      "episode_id": 0,
      "step": 0,
      "obs_t_path": "frames/ep000_step0000.png",
      "action": "right",
      "obs_next_path": "frames/ep000_step0001.png",
      "state_t": [4, 4],
      "state_next": [5, 4],
      "hit_boundary": false
    }
  ]
}
```

## 检查导出结果

下载 `grid-world-visual-dataset.zip` 后解压，确认：

- `dataset/metadata.json` 存在。
- `dataset/frames/` 下存在 `epXXX_stepXXXX.png`。
- `metadata.json` 中每条 transition 的 `obs_t_path` 和 `obs_next_path` 都能在 `dataset/frames/` 中找到。
- 撞边界样本的 `state_t` 和 `state_next` 相同，且 `hit_boundary` 为 `true`。
