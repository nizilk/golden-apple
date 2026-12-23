const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  nativeImage
} = require("electron");

const path = require("node:path");
const fs = require("node:fs/promises");
const { pathToFileURL } = require("node:url");

let mainWindow = null;
let resourceRootPath = null;



// ============================================================
// 路径
// ============================================================


const APP_ROOT = path.resolve(
  __dirname,
  ".."
);

// 开发时：D:\GoldenApple
// 打包后：exe 所在目录
const PROJECT_ROOT = app.isPackaged
  ? path.dirname(process.execPath)
  : path.resolve(APP_ROOT, "..");

// 数据永远放在程序目录旁边的 data
const DATA_ROOT = path.join(
  PROJECT_ROOT,
  "data"
);

// D:\GoldenApple\data\private-xhs
const XHS_DATA_ROOT = path.join(
  DATA_ROOT,
  "private-xhs"
);

const LIB_DATA_ROOT =
  path.join(
    DATA_ROOT,
    "private-library"
  );

const LIB_ARTICLES_ROOT =
  path.join(
    LIB_DATA_ROOT,
    "articles"
  );

const LIB_COVER_PATH =
  path.join(
    LIB_DATA_ROOT,
    "cover"
  );

const LIB_PAGES_FILE =
  path.join(
    LIB_DATA_ROOT,
    "pages.json"
  );

const SETTINGS_FILE = path.join(
  DATA_ROOT,
  "settings.json"
);




// ========================================================================================================================
// 公共
// ========================================================================================================================


// 安全的数据路径

function getSafeDataPath(relativePath, data_root=DATA_ROOT) {

  const root =
    path.resolve(
      data_root
    );

  const target =
    path.resolve(
      data_root,
      relativePath
    );

  if(
    target !== root &&
    !target.startsWith(
      root + path.sep
    )
  ){
    throw new Error(
      "Invalid data path"
    );
  }

  return target;
}


// ============================================================
// 创建窗口
// ============================================================

function createWindow() {

  mainWindow =
    new BrowserWindow({

      show: false,

      icon:
        path.join(
          APP_ROOT,
          "build",
          "icon.ico"
        ),

      minWidth: 1000,

      minHeight: 700,

      webPreferences: {

        preload:
          path.join(
            APP_ROOT,
            "preload",
            "preload.js"
          ),

        contextIsolation: true,

        nodeIntegration: false,

      }

    });

  
  // 打开开发者工具
  // mainWindow.webContents.openDevTools();


  // 删除 Electron 默认菜单栏
  mainWindow.setMenu(null);


  // 加载 GoldenApple 首页
  mainWindow.loadFile(
    path.join(
      APP_ROOT,
      "renderer",
      "index.html"
    )
  );

  mainWindow.maximize();
  mainWindow.show();

}










// ========================================================================================================================
// XHS
// ========================================================================================================================


/* ============================================================
   XHS：系统原生媒体文件选择窗口
   ============================================================ */

ipcMain.handle(
  "xhs:chooseMediaFiles",
  async (_event, currentMode = null) => {

    // 只接受合法模式
    if(
      currentMode !== null &&
      currentMode !== "image" &&
      currentMode !== "video"
    ){
      throw new Error("无效的 XHS 媒体模式");
    }

    // 视频模式已经有一个视频，不允许继续选择
    if(currentMode === "video"){
      return [];
    }

    const imageExtensions = [
      "png",
      "jpg",
      "jpeg",
      "gif",
      "webp",
      "bmp",
      "avif"
    ];

    const videoExtensions = [
      "mp4",
      "webm",
      "mov",
      "m4v"
    ];

    // 图片模式只能选择图片
    // 空模式允许选择图片或视频
    const extensions =
      currentMode === "image"
        ? imageExtensions
        : [
            ...imageExtensions,
            ...videoExtensions
          ];

    const result =
      await dialog.showOpenDialog(
        mainWindow,
        {

          title: "私人小红书 - 选择媒体",

          // 默认打开已设置的收藏资源文件夹
          defaultPath:
            resourceRootPath ||
            app.getPath("home"),

          properties: [
            "openFile",
            "multiSelections"
          ],

          filters: [
            {
              name: "图片和视频",
              extensions
            }
          ]

        }
      );

    // 用户取消选择
    if(
      result.canceled ||
      result.filePaths.length === 0
    ){
      return [];
    }

    return result.filePaths;

  }
);




/* ============================================================
   XHS：获取本地视频的 file URL
   只用于读取视频帧，不复制、不修改原视频
   ============================================================ */

ipcMain.handle(
  "xhs:getLocalFileUrl",
  async (_event, filePath) => {

    if (
      typeof filePath !== "string" ||
      !path.isAbsolute(filePath)
    ) {
      throw new Error("无效的本地视频路径");
    }

    await fs.access(filePath);

    return pathToFileURL(filePath).href;

  }
);



/* ============================================================
   XHS：通过系统获取视频缩略图并保存为 JPEG
   不复制、不修改、不删除原视频
   ============================================================ */

ipcMain.handle(
  "xhs:generateVideoCover",
  async (_event, videoPath, postId) => {

    // 检查视频路径
    if (
      typeof videoPath !== "string" ||
      !path.isAbsolute(videoPath)
    ) {
      throw new Error("无效的视频路径");
    }

    // 检查 Post ID，避免文件名注入
    if (
      typeof postId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,80}$/.test(postId)
    ) {
      throw new Error("无效的 Post ID");
    }

    // 只接受当前 XHS 支持的视频格式
    const ext = path.extname(videoPath).toLowerCase();

    if (
      ![".mp4", ".webm", ".mov", ".m4v"].includes(ext)
    ) {
      throw new Error("不支持的视频格式");
    }

    // 确认视频确实存在
    const stat = await fs.stat(videoPath);

    if (!stat.isFile()) {
      throw new Error("视频文件不存在");
    }

    // 确认当前 Electron 平台支持系统缩略图接口
    if (
      typeof nativeImage.createThumbnailFromPath !== "function"
    ) {
      throw new Error("当前系统不支持获取系统视频缩略图");
    }

    // 请求系统生成缩略图
    const thumbnail =
      await nativeImage.createThumbnailFromPath(
        videoPath,
        {
          width: 640,
          height: 640
        }
      );

    // 系统没有提供有效缩略图
    if (thumbnail.isEmpty()) {
      throw new Error("系统没有返回有效的视频缩略图");
    }

    // 编码为 JPEG，质量 82
    const jpegBuffer = thumbnail.toJPEG(82);

    if (!jpegBuffer || jpegBuffer.length === 0) {
      throw new Error("视频缩略图 JPEG 编码失败");
    }

    // 生成独立文件名
    const filename =
      `video-cover-${postId}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.jpg`;

    // 保存到 XHS 自己的媒体目录
    const mediaDirectory =
      path.join(XHS_DATA_ROOT, "media");

    await fs.mkdir(
      mediaDirectory,
      {
        recursive: true
      }
    );

    const coverPath =
      path.join(mediaDirectory, filename);

    await fs.writeFile(
      coverPath,
      jpegBuffer
    );

    return filename;

  }
);



// ========================================================================================================================
// library
// ========================================================================================================================


// ============================================================
// 读取所有文章
// ============================================================

ipcMain.handle(
  "library:listArticles",
  async () => {

    await fs.mkdir(
      LIB_ARTICLES_ROOT,
      {
        recursive: true
      }
    );

    const files =
      await fs.readdir(
        LIB_ARTICLES_ROOT
      );

    const articles = [];

    for(const file of files){

      if(
        !file.toLowerCase().endsWith(".json")
      ){
        continue;
      }

      try{

        const fullPath =
          path.join(
            LIB_ARTICLES_ROOT,
            file
          );

        const text =
          await fs.readFile(
            fullPath,
            "utf8"
          );

        const article =
          JSON.parse(text);

        if(article && article.id){
          articles.push(article);
        }

      }catch(error){

        console.warn(
          "无法读取 Library JSON:",
          file,
          error
        );

      }

    }

    return articles;

  }
);


// ============================================================
// 保存单篇文章
// ============================================================

ipcMain.handle(
  "library:saveArticle",
  async (
    event,
    article
  ) => {

    if(
      !article ||
      typeof article !== "object" ||
      !article.id
    ){

      throw new Error(
        "无效的 Library 文章数据。"
      );

    }

    await fs.mkdir(
      LIB_ARTICLES_ROOT,
      {
        recursive: true
      }
    );

    const filename =
      `${article.id}.json`;

    const filePath =
      path.join(
        LIB_ARTICLES_ROOT,
        filename
      );

    await fs.writeFile(
      filePath,
      JSON.stringify(
        article,
        null,
        2
      ),
      "utf8"
    );

    return true;

  }
);


// ============================================================
// 删除文章
// ============================================================

ipcMain.handle(
  "library:deleteArticle",
  async (
    event,
    articleId
  ) => {

    if(
      typeof articleId !== "string" ||
      !articleId
    ){

      throw new Error(
        "无效的文章 ID。"
      );

    }

    const filePath =
      path.join(
        LIB_ARTICLES_ROOT,
        `${articleId}.json`
      );

    try{

      await fs.unlink(
        filePath
      );

    }catch(error){

      if(error.code !== "ENOENT"){
        throw error;
      }

    }

    return true;

  }
);


// ============================================================
// Pages
// ============================================================

ipcMain.handle(
  "library:readPages",
  async () => {

    try {

      const text =
        await fs.readFile(
          LIB_PAGES_FILE,
          "utf8"
        );

      const data =
        JSON.parse(text);

      return {
        home:
          data?.home || null,

        list:
          Array.isArray(data?.list)
            ? data.list
            : []
      };

    } catch(error) {

      if(error.code === "ENOENT") {

        return {
          home: null,
          list: []
        };

      }

      throw error;

    }

  }
);


ipcMain.handle(
  "library:savePages",
  async (
    _event,
    pagesData
  ) => {

    if(
      !pagesData ||
      typeof pagesData !== "object"
    ){

      throw new Error(
        "Library pages 数据无效。"
      );

    }

    const data = {
      home:
        pagesData.home || null,

      list:
        Array.isArray(pagesData.list)
          ? pagesData.list
          : []
    };

    await fs.mkdir(
      LIB_DATA_ROOT,
      {
        recursive: true
      }
    );

    await fs.writeFile(
      LIB_PAGES_FILE,
      JSON.stringify(
        data,
        null,
        2
      ),
      "utf8"
    );

    return true;

  }
);


ipcMain.handle(
  "library:chooseCoverFile",
  async () => {

    const result =
      await dialog.showOpenDialog(
        mainWindow,
        {
          properties:[
            "openFile"
          ],
          filters:[
            {
              name:"图片",
              extensions:[
                "png",
                "jpg",
                "jpeg",
                "gif",
                "webp",
                "bmp",
                "avif"
              ]
            }
          ]
        }
      );

    if(
      result.canceled ||
      result.filePaths.length === 0
    ){
      return null;
    }

    return result.filePaths[0];

  }
);


ipcMain.handle(
  "library:saveCoverFile",
  async (
    _event,
    filePath
  ) => {

    if(
      typeof filePath !== "string" ||
      !filePath
    ){
      throw new Error(
        "无效的头图文件路径。"
      );
    }

    const ext =
      path.extname(filePath)
        .toLowerCase();

    const allowed =
      [
        ".png",
        ".jpg",
        ".jpeg",
        ".gif",
        ".webp",
        ".bmp",
        ".avif"
      ];

    if(!allowed.includes(ext)){
      throw new Error(
        "不支持的头图格式。"
      );
    }

    await fs.mkdir(
      LIB_DATA_ROOT,
      {
        recursive:true
      }
    );

    const files =
      await fs.readdir(
        LIB_DATA_ROOT
      );

    for(const file of files){

      if(
        /^cover\.(png|jpg|jpeg|gif|webp|bmp|avif)$/i
          .test(file)
      ){

        await fs.rm(
          path.join(
            LIB_DATA_ROOT,
            file
          ),
          {
            force:true
          }
        );

      }

    }

    const targetPath =
      path.join(
        LIB_DATA_ROOT,
        `cover${ext}`
      );

    await fs.copyFile(
      filePath,
      targetPath
    );

    return `cover${ext}`;
  }
);


ipcMain.handle(
  "library:chooseArticleFile",
  async () => {

    const result =
      await dialog.showOpenDialog(
        mainWindow,
        {
          properties: [
            "openFile"
          ],

          filters: [
            {
              name: "Word 文档",
              extensions: [
                "docx"
              ]
            }
          ]

        }
      );

    if(
      result.canceled ||
      result.filePaths.length === 0
    ){

      return null;

    }

    const filePath =
      result.filePaths[0];

    const buffer =
      await fs.readFile(
        filePath
      );

    return {
      path: filePath,
      name: path.basename(filePath),
      data: buffer.toString(
        "base64"
      )
    };

  }
);


ipcMain.handle(
  "library:readArticleFile",
  async (
    _event,
    filePath
  ) => {

    if(
      typeof filePath !== "string" ||
      !filePath
    ){
      throw new Error(
        "无效的文章文件路径。"
      );
    }

    return await fs.readFile(
      filePath
    );

  }
);
















// ========================================================================================================================
// 未整理
// ========================================================================================================================


// ============================================================
// 选择资源文件夹
// ============================================================

ipcMain.handle(
  "resource:choose",
  async () => {

    const result =
      await dialog.showOpenDialog(
        mainWindow,
        {
          properties: [
            "openDirectory"
          ]
        }
      );

    if(
      result.canceled ||
      result.filePaths.length === 0
    ){

      return null;

    }

    resourceRootPath =
      result.filePaths[0];

    // 保存为 GoldenApple 的全局资源目录。
    // XHS、Library 等功能以后共用这里。
    let settings = {};

    try{

      const text =
        await fs.readFile(
          SETTINGS_FILE,
          "utf8"
        );

      settings =
        JSON.parse(text);

    }catch(error){

      if(error.code !== "ENOENT"){
        console.warn(
          "读取 settings.json 失败：",
          error
        );
      }

    }

    settings.version =
      settings.version || 1;

    settings.resourceRoot =
      resourceRootPath;

    await fs.mkdir(
      DATA_ROOT,
      {
        recursive: true
      }
    );

    await fs.writeFile(
      SETTINGS_FILE,
      JSON.stringify(
        settings,
        null,
        2
      ),
      "utf8"
    );

    return resourceRootPath;

  }
);


ipcMain.handle(
  "resource:getCurrent",
  async () => {

    // 如果当前 Electron 进程已经有路径，
    // 直接返回。
    if(resourceRootPath){

      return resourceRootPath;

    }

    // 否则从全局 settings.json 恢复。
    try{

      const text =
        await fs.readFile(
          SETTINGS_FILE,
          "utf8"
        );

      const settings =
        JSON.parse(text);

      const savedPath =
        settings.resourceRoot;

      if(!savedPath){
        return null;
      }

      // 确认路径仍然存在。
      await fs.access(
        savedPath
      );

      resourceRootPath =
        savedPath;

      return resourceRootPath;

    }catch(error){

      resourceRootPath =
        null;

      return null;

    }

  }
);


function getSafeResourcePath(
  relativePath
){

  if(!resourceRootPath){

    throw new Error(
      "尚未选择资源文件夹"
    );

  }


  const root =
    path.resolve(
      resourceRootPath
    );


  const target =
    path.resolve(
      resourceRootPath,
      relativePath
    );


  if(
    target !== root &&
    !target.startsWith(
      root + path.sep
    )
  ){

    throw new Error(
      "Invalid resource path"
    );

  }


  return target;

}




ipcMain.handle(
  "resource:list",
  async (
    _event,
    relativePath = ""
  ) => {

    const dirPath =
      getSafeResourcePath(
        relativePath
      );


    const entries =
      await fs.readdir(
        dirPath,
        {
          withFileTypes: true
        }
      );


    return entries.map(
      entry => ({

        name:
          entry.name,

        isFile:
          entry.isFile(),

        isDirectory:
          entry.isDirectory()

      })
    );

  }
);

ipcMain.handle(
  "data:readDataURL",
  async (
    _event,
    relativePath
  ) => {

    const filePath =
      getSafeDataPath(
        relativePath
      );


    const buffer =
      await fs.readFile(
        filePath
      );


    const ext =
      path.extname(
        filePath
      ).toLowerCase();


    const mimeMap = {

      ".png":
        "image/png",

      ".jpg":
        "image/jpeg",

      ".jpeg":
        "image/jpeg",

      ".gif":
        "image/gif",

      ".webp":
        "image/webp",

      ".bmp":
        "image/bmp",

      ".avif":
        "image/avif",

      ".mp4":
        "video/mp4",

      ".webm":
        "video/webm",

      ".mov":
        "video/quicktime",

      ".m4v":
        "video/x-m4v"

    };


    const mime =
      mimeMap[ext] ||
      "application/octet-stream";


    return `data:${mime};base64,${buffer.toString("base64")}`;

  }
);


ipcMain.handle(
  "resource:readDataURL",
  async (
    _event,
    relativePath
  ) => {

    const filePath =
      getSafeResourcePath(
        relativePath
      );


    const buffer =
      await fs.readFile(
        filePath
      );


    const ext =
      path.extname(
        filePath
      ).toLowerCase();


    const mimeMap = {

      ".png":
        "image/png",

      ".jpg":
        "image/jpeg",

      ".jpeg":
        "image/jpeg",

      ".gif":
        "image/gif",

      ".webp":
        "image/webp",

      ".bmp":
        "image/bmp",

      ".avif":
        "image/avif",

      ".mp4":
        "video/mp4",

      ".webm":
        "video/webm",

      ".mov":
        "video/quicktime",

      ".m4v":
        "video/x-m4v"

    };


    const mime =
      mimeMap[ext] ||
      "application/octet-stream";


    return `data:${mime};base64,${buffer.toString("base64")}`;

  }
);


ipcMain.handle(
  "file:readDataURL",
  async (
    _event,
    filePath
  ) => {

    if(
      typeof filePath !== "string" ||
      !filePath
    ){

      throw new Error(
        "无效的文件路径。"
      );

    }

    const buffer =
      await fs.readFile(
        filePath
      );

    const ext =
      path.extname(
        filePath
      ).toLowerCase();

    const mimeMap = {

      ".png":
        "image/png",

      ".jpg":
        "image/jpeg",

      ".jpeg":
        "image/jpeg",

      ".gif":
        "image/gif",

      ".webp":
        "image/webp",

      ".bmp":
        "image/bmp",

      ".avif":
        "image/avif",

      ".mp4":
        "video/mp4",

      ".webm":
        "video/webm",

      ".mov":
        "video/quicktime",

      ".m4v":
        "video/x-m4v"

    };

    const mime =
      mimeMap[ext] ||
      "application/octet-stream";

    return `data:${mime};base64,${buffer.toString("base64")}`;

  }
);



ipcMain.handle(
  "data:writeBinary",
  async (
    _event,
    relativePath,
    arrayBuffer
  ) => {

    const filePath =
      getSafeDataPath(
        relativePath
      );


    await fs.mkdir(
      path.dirname(filePath),
      {
        recursive: true
      }
    );


    await fs.writeFile(
      filePath,
      Buffer.from(arrayBuffer)
    );


    return true;

  }
);



ipcMain.handle(
  "data:list",
  async (
    _event,
    relativePath
  ) => {

    const dirPath =
      getSafeDataPath(
        relativePath
      );


    const entries =
      await fs.readdir(
        dirPath,
        {
          withFileTypes: true
        }
      );


    return entries.map(
      entry => ({

        name:
          entry.name,

        isFile:
          entry.isFile(),

        isDirectory:
          entry.isDirectory()

      })
    );

  }
);










// ============================================================
// 创建数据目录
// ============================================================

async function ensureDataDirectories() {

  await fs.mkdir(
    DATA_ROOT,
    {
      recursive: true
    }
  );

  await fs.mkdir(
    XHS_DATA_ROOT,
    {
      recursive: true
    }
  );

  await fs.mkdir(
    LIB_DATA_ROOT,
    {
      recursive: true
    }
  );

  await fs.mkdir(
    LIB_ARTICLES_ROOT,
    {
      recursive: true
    }
  );

}




// ============================================================
// 获取 XHS 数据目录
// ============================================================

ipcMain.handle(
  "storage:getXhsDirectory",
  async () => {

    await ensureDataDirectories();

    return XHS_DATA_ROOT;

  }
);


// ============================================================
// 读取数据文件
// ============================================================

ipcMain.handle(
  "data:read",
  async (
    _event,
    relativePath
  ) => {

    const filePath =
      getSafeDataPath(
        relativePath
      );

    return await fs.readFile(
      filePath,
      "utf8"
    );

  }
);


// ============================================================
// 写入数据文件
// ============================================================

ipcMain.handle(
  "data:write",
  async (
    _event,
    relativePath,
    data
  ) => {

    const filePath =
      getSafeDataPath(
        relativePath
      );

    await fs.mkdir(
      path.dirname(filePath),
      {
        recursive: true
      }
    );

    await fs.writeFile(
      filePath,
      data,
      "utf8"
    );

    return true;

  }
);


// ============================================================
// 删除数据文件
// ============================================================

ipcMain.handle(
  "data:delete",
  async (
    _event,
    relativePath
  ) => {

    const filePath =
      getSafeDataPath(
        relativePath
      );

    await fs.rm(
      filePath,
      {
        force: true
      }
    );

    return true;

  }
);


// ============================================================
// 创建数据目录
// ============================================================

ipcMain.handle(
  "data:mkdir",
  async (
    _event,
    relativePath
  ) => {

    const dirPath =
      getSafeDataPath(
        relativePath
      );

    await fs.mkdir(
      dirPath,
      {
        recursive: true
      }
    );

    return true;

  }
);





// ============================================================
// Electron 启动
// ============================================================

app.whenReady().then(
  async () => {

    await ensureDataDirectories();

    // 启动时恢复上一次使用的资源文件夹。
    try{

      const text =
        await fs.readFile(
          SETTINGS_FILE,
          "utf8"
        );

      const settings =
        JSON.parse(text);

      const savedPath =
        settings.resourceRoot;

      if(savedPath){

        await fs.access(
          savedPath
        );

        resourceRootPath =
          savedPath;

      }

    }catch(error){

      // settings 不存在、路径失效或 JSON 损坏，
      // 都不阻止程序启动。
      resourceRootPath =
        null;

    }

    createWindow();

  }
);


app.on(
  "window-all-closed",
  () => {

    if (
      process.platform !== "darwin"
    ) {

      app.quit();

    }

  }
);


// ============================================================
// settings
// ============================================================

ipcMain.handle(
  "settings:read",
  async () => {

    try {

      const text =
        await fs.readFile(
          SETTINGS_FILE,
          "utf8"
        );

      return JSON.parse(text);

    } catch (error) {

      if(error.code === "ENOENT") {
        return {};
      }

      throw error;

    }

  }
);


ipcMain.handle(
  "settings:write",
  async (event, settings) => {

    await fs.mkdir(
      DATA_ROOT,
      {
        recursive: true
      }
    );

    await fs.writeFile(
      SETTINGS_FILE,
      JSON.stringify(
        settings,
        null,
        2
      ),
      "utf8"
    );

    return true;

  }
);



