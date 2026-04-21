from flask import Flask, request, jsonify, send_from_directory
import pandas as pd
import os
from flask_cors import CORS
import sys

app = Flask(__name__)
CORS(app)

# 현재 파일의 디렉토리 경로
DIRECTORY = os.path.dirname(os.path.abspath(__file__))

@app.route('/')
def index():
    return send_from_directory(DIRECTORY, 'index.html')

@app.route('/<path:path>')
def static_files(path):
    return send_from_directory(DIRECTORY, path)

# Global Data
experts_df = None

def load_default_data():
    global experts_df
    default_path = 'default_data.xlsx'
    if os.path.exists(default_path):
        try:
            # We assume the same column structure (Column C and H)
            experts_df = pd.read_excel(default_path)
            print("--- 기본 데이터베이스(default_data.xlsx) 로드 완료 ---")
        except Exception as e:
            print(f"기본 데이터 로드 중 오류: {e}")

# Initial load
load_default_data()

@app.route('/init', methods=['GET'])
def init_app():
    global experts_df
    if experts_df is not None:
        try:
            experts = experts_df.iloc[:, 2].unique().tolist() # Column C
            experts = [str(e).strip() for e in experts if str(e).strip() != "Expert Name" and str(e).strip() != 'nan']
            return jsonify({
                "status": "success",
                "experts": experts,
                "fileName": "기본 데이터베이스 (로드됨)"
            })
        except:
            pass
    return jsonify({"status": "no_data"})

@app.route('/upload', methods=['POST'])
def upload_file():
    if 'file' not in request.files:
        print("Error: No file part in request")
        return jsonify({"error": "파일이 전송되지 않았습니다."}), 400
    
    file = request.files['file']
    if file.filename == '':
        print("Error: No selected file")
        return jsonify({"error": "선택된 파일이 없습니다."}), 400
    
    if file:
        try:
            print(f"Processing file: {file.filename}")
            # 엑셀 파일 읽기 (pandas 사용)
            # engine='openpyxl'을 명시적으로 사용
            df = pd.read_excel(file, engine='openpyxl')
            
            expert_map = {}
            # C열(인덱스 2), H열(인덱스 7) 추출
            for i in range(len(df)):
                try:
                    # NaN 값 체크 및 문자열 변환
                    name = str(df.iloc[i, 2]).strip() if not pd.isna(df.iloc[i, 2]) else ""
                    content = str(df.iloc[i, 7]).strip() if not pd.isna(df.iloc[i, 7]) else ""
                    
                    if name and content and name.lower() != 'nan' and content.lower() != 'nan' and name != 'Expert Name':
                        # 이름이 이미 있으면 리스트에 추가, 없으면 새로 생성
                        if name in expert_map:
                            expert_map[name].append(content)
                        else:
                            expert_map[name] = [content]
                except Exception as e:
                    continue
            
            # 맵을 전문가 리스트로 변환
            experts = []
            for name, contents in expert_map.items():
                experts.append({
                    "name": name,
                    "content": "\n\n".join(contents) # 여러 인터뷰 내용을 줄바꿈으로 연결
                })
            
            print(f"Successfully processed {len(experts)} unique experts (from {len(df)} rows).")
            return jsonify({
                "filename": file.filename,
                "experts": experts,
                "count": len(experts)
            })
        except Exception as e:
            print(f"Error during file processing: {str(e)}")
            return jsonify({"error": f"파일 처리 중 오류 발생: {str(e)}"}), 500

from google import genai

@app.route('/ask', methods=['POST'])
def ask_ai():
    data = request.json
    api_key = data.get('apiKey')
    prompt = data.get('prompt')
    
    if not api_key or not prompt:
        return jsonify({"error": "API Key와 질문 내용이 필요합니다."}), 400
    
    try:
        # 최신 google-genai SDK 사용
        client = genai.Client(api_key=api_key.strip())
        
        # 모델명을 명시적으로 확인하기 위해 list_models 시도
        available_models = []
        try:
            for m in client.models.list():
                available_models.append(m.name)
        except:
            pass

        print(f"Sending request to Gemini AI (gemini-flash-latest)...")
        response = client.models.generate_content(
            model='gemini-flash-latest',
            contents=prompt
        )
        
        return jsonify({"answer": response.text})
    except Exception as e:
        error_msg = str(e)
        print(f"AI Error: {error_msg}")
        return jsonify({"error": f"AI 응답 생성 중 오류가 발생했습니다: {error_msg}"}), 500


if __name__ == '__main__':
    port = int(os.environ.get('PORT', 8888))
    print(f"--- 서버가 시작되었습니다 (Port: {port}) ---")
    app.run(host='0.0.0.0', port=port)
