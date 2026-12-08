# Hi-Coding의 경험에서 Home-Socket으로

[Home-Socket README로 돌아가기](../README.md) · [Hi-Coding 저장소](https://github.com/Dev-SSW/Hi-Coding-org_BE)

## 프로젝트의 관계

**Hi-Coding**은 팀 단위로 스마트팜 키트 쇼핑몰과 식물 관리 서비스를 구현하고 AWS 환경에서 운영한 프로젝트입니다. **Home-Socket**은 당시 커머스 도메인과 서버 운영에서 학습한 내용을 바탕으로 새로 구성한 **개인 백엔드 프로젝트**입니다. 두 프로젝트는 같은 서비스의 버전이 아니므로 기능·성능을 일대일로 비교하지 않습니다.

## 기술적 변화

| 관점 | Hi-Coding (팀 프로젝트) | Home-Socket (개인 프로젝트) |
| --- | --- | --- |
| 핵심 서비스 | 스마트팜 키트 쇼핑몰, 식물 관리 | 커머스 도메인 재구성 및 운영 구조 개선 |
| 데이터베이스 | AWS RDS · MySQL · JPA | OCI 별도 DB 서버 · PostgreSQL · Flyway |
| 파일 저장소 | AWS S3 | OCI Object Storage |
| 캐시 | 별도 Redis 캐시 미적용 | 카테고리·상품·리뷰 조회 Redis 캐시 |
| 이벤트·알림 | 동기적 비즈니스 처리 중심 | Kafka `order.paid`, 알림 저장, WebSocket/STOMP 전송 |
| 배포 | Jenkins → Docker 이미지 → Docker Hub → EC2 | GitHub Actions → JAR 전송 → OCI 서버에서 앱 컨테이너 재생성 |
| 검증 | 기능 개발 및 운영 경험 중심 | k6 시나리오를 통한 인덱스·Redis 유무 비교 |

> Nginx, HTTPS, Fail2Ban과 같은 운영 보안 요소는 **Hi-Coding에서도 구성한 경험**이 있습니다. 따라서 Home-Socket에서 처음 도입한 기술로 분류하지 않습니다.

## Home-Socket에서 구체화한 설계

### 1. 조회 성능을 실험 가능한 형태로 관리

상품·카테고리·리뷰 조회에 Redis 캐시를 적용하고, 인덱스 유무와 캐시 적용 전후를 통제된 테스트 데이터·시나리오에서 비교했습니다. 집계된 k6 p95는 Read 21.49ms → 19.33ms, Write 125.19ms → 73.77ms로 기록되어 있습니다. **이는 Home-Socket 내부의 전후 비교이며 Hi-Coding 대비 개선율이 아닙니다.** 개별 API에서는 회귀도 있을 수 있으므로 [성능 문서](performance.md)에 세부 결과를 보존합니다.

### 2. 동시 요청 시 데이터 정합성 고려

상품 재고·발급 쿠폰 등 동시에 변경될 수 있는 데이터에 비관적 락을 적용하고, 장바구니 상품·쿠폰 발급의 중복 생성에는 Unique 제약을 적용했습니다. **실제 운영 사고 이후의 수정이 아니라 예방 목적으로 도입한 설계**입니다.

### 3. 결제 후속 처리 분리

Mock 결제 승인 트랜잭션 커밋 이후 Kafka에 `order.paid` 이벤트를 발행하고, Consumer가 알림을 저장한 뒤 WebSocket/STOMP로 전달합니다. 알림 중복 저장은 `dedup_key` Unique 제약으로 방지합니다. 다만 DB 커밋 이후 Kafka 전송이 실패할 수 있으므로, 전송 보장·재처리 문제는 상세 설계 검증 대상입니다.

### 4. 배포 과정의 확인과 복구 절차

GitHub Actions가 `main` Push에서 JAR를 전송하고 운영 서버에서 앱 컨테이너를 갱신합니다. 기존 JAR 백업, `/v3/api-docs` HTTP 응답 확인, 실패 시 이전 JAR 복구 시도가 워크플로에 포함됩니다. 이 HTTP 응답 확인을 **Actuator의 Health 또는 Readiness 검증**으로 부르지는 않습니다. 실제 빌드 명령의 테스트 제외 설정은 [CI/CD 상세 문서](ci-cd.md)에 기록합니다.

## 관련 기록

- [Home-Socket 성능 및 인덱스 실험](performance.md)
- [Home-Socket CI/CD 구조](ci-cd.md)
- [Home-Socket 문제 해결 기록](troubleshooting.md)
- [Hi-Coding 배포·운영 기록](https://github.com/Dev-SSW/Hi-Coding-org_BE/blob/main/docs/deployment-archive.md)
- [Hi-Coding Jenkins 파이프라인](https://github.com/Dev-SSW/Hi-Coding-org_BE/blob/main/docs/jenkins-ci-cd.md)
