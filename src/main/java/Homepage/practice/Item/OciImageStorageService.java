package Homepage.practice.Item;

import Homepage.practice.Exception.ImageFailure;
import Homepage.practice.Item.DTO.ItemImageDownloadResponse;
import com.oracle.bmc.model.BmcException;
import com.oracle.bmc.objectstorage.ObjectStorageClient;
import com.oracle.bmc.objectstorage.requests.DeleteObjectRequest;
import com.oracle.bmc.objectstorage.requests.GetObjectRequest;
import com.oracle.bmc.objectstorage.requests.PutObjectRequest;
import com.oracle.bmc.objectstorage.responses.GetObjectResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.MemoryCacheImageInputStream;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Iterator;
import java.util.Locale;
import java.util.UUID;

/** OCI 파일 업로드/조회/삭제. */
@Slf4j
@Service
@RequiredArgsConstructor
public class OciImageStorageService {
    private static final int MAX_SIZE = 5 * 1024 * 1024;
    private final ObjectStorageClient objectStorageClient;

    @Value("${oci.storage.namespace:}")
    private String namespace;

    @Value("${oci.storage.bucket:}")
    private String bucket;

    /** 파일 검사 → UUID 키 생성 → OCI 업로드 → 키 반환 */
    public String upload(MultipartFile file) {
        // 파일 제한 조건
        if (file.isEmpty()) {
            throw new ImageFailure(HttpStatus.BAD_REQUEST, "이미지 파일이 비어 있습니다.");
        }
        if (file.getSize() > MAX_SIZE) {
            throw new ImageFailure(HttpStatus.PAYLOAD_TOO_LARGE, "이미지는 최대 5MB입니다.");
        }

        // 파일 내용 읽기
        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException ex) {
            throw new ImageFailure(HttpStatus.BAD_REQUEST, "이미지 파일을 읽을 수 없습니다.");
        }
        if (bytes.length > MAX_SIZE) {
            throw new ImageFailure(HttpStatus.PAYLOAD_TOO_LARGE, "이미지는 최대 5MB입니다.");
        }

        // 확장자를 찾고, UUID로 저장할 키 이름을 만듦
        String extension = getImageExtension(bytes);
        String objectKey = "products/" + UUID.randomUUID() + "." + extension;

        // ByteArrayInputStream은 메모리의 bytes를 순서대로 읽게 해준다.
        try (ByteArrayInputStream inputStream = new ByteArrayInputStream(bytes)) {
            PutObjectRequest request = PutObjectRequest.builder()
                    .namespaceName(namespace)               // 어느 namespace인지
                    .bucketName(bucket)                     // 어느 버킷에 저장할지
                    .objectName(objectKey)                  // 어떤 이름으로 저장할지
                    .contentType(getContentType(objectKey)) // 이미지 형식
                    .contentLength((long) bytes.length)     // 데이터 크기
                    .putObjectBody(inputStream)             // 실제 보낼 데이터
                    .build();
            // 실제 전송 및 키 반환
            objectStorageClient.putObject(request);
            return objectKey;
        } catch (Exception ex) {
            log.warn("OCI 업로드 결과 확인이 필요합니다. objectKey={}", objectKey);
            throw storageUnavailable();
        }
    }

    /** 파일 내용 검사 */
    private String getImageExtension(byte[] bytes) {
        // ByteArrayInputStream이 배열에서 데이터를 읽을 수 있게함
        // MemoryCacheImageInputStream은 그 위에 이미지 해석기가 필요한 위치를 찾아 읽을 수 있는 기능 제공
        try (MemoryCacheImageInputStream inputStream = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
            // 파일 내용을 읽을 수 있는 ImageReader를 찾고, 첫 번째 해석기를 사용
            Iterator<ImageReader> readers = ImageIO.getImageReaders(inputStream);
            if (!readers.hasNext()) {
                throw new ImageFailure(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "JPEG, PNG, WebP 이미지만 업로드할 수 있습니다.");
            }

            ImageReader reader = readers.next();
            try {
                String format = reader.getFormatName().toLowerCase(Locale.ROOT);
                // jpeg, png, webp인지 확인
                if (!format.equals("jpeg") && !format.equals("jpg") && !format.equals("png") && !format.equals("webp")) {
                    throw new ImageFailure(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "JPEG, PNG, WebP 이미지만 업로드할 수 있습니다.");
                }

                reader.setInput(inputStream);
                // 작은 파일이어도 압축을 풀면 큰 이미지일 수 있어, 디코딩 전 해상도를 제한
                if ((long) reader.getWidth(0) * reader.getHeight(0) > 32_000_000L) {
                    throw new ImageFailure(HttpStatus.BAD_REQUEST, "이미지 해상도는 최대 3200만 화소입니다.");
                }

                // 이미지를 실제로 읽어서 해석이 되는지 확인
                if (reader.read(0) == null) {
                    throw new IOException("Invalid image");
                }

                // jpeg는 jpg로 통일
                return format.equals("jpeg") ? "jpg" : format;
            } finally {
                // 이미지 해석기 자원 정리
                reader.dispose();
            }
        } catch (ImageFailure ex) {
            throw ex;
        } catch (IOException | RuntimeException ex) {
            throw new ImageFailure(HttpStatus.BAD_REQUEST, "손상된 이미지 파일입니다.");
        }
    }

    /** 키를 통해 OCI에서 파일을 읽어오기 */
    public ItemImageDownloadResponse download(String objectKey) {
        try {
            GetObjectRequest request = GetObjectRequest.builder()
                    .namespaceName(namespace)
                    .bucketName(bucket)
                    .objectName(objectKey)
                    .build();
            // 파일 가져오기 요청
            GetObjectResponse response = objectStorageClient.getObject(request);

            return new ItemImageDownloadResponse(
                    response.getInputStream(),
                    response.getContentLength(),
                    getContentType(objectKey));
        } catch (BmcException ex) {
            if (isObjectNotFound(ex)) {
                throw new ImageFailure(HttpStatus.NOT_FOUND, "저장된 이미지 객체가 없습니다.");
            }
            throw storageUnavailable();
        } catch (Exception ex) {
            throw storageUnavailable();
        }
    }

    /** 이미 삭제된 객체는 성공으로 처리 */
    public void delete(String objectKey) {
        try {
            DeleteObjectRequest request = DeleteObjectRequest.builder()
                    .namespaceName(namespace)
                    .bucketName(bucket)
                    .objectName(objectKey)
                    .build();
            // 요청에 해당하는 이미지 파일 삭제
            objectStorageClient.deleteObject(request);
        } catch (BmcException ex) {
            if (!isObjectNotFound(ex)) {
                throw storageUnavailable();
            }
        } catch (Exception ex) {
            throw storageUnavailable();
        }
    }

    // 형식을 나타내는 문자열 반환
    private String getContentType(String objectKey) {
        if (objectKey.endsWith(".png")) {
            return "image/png";
        }
        if (objectKey.endsWith(".webp")) {
            return "image/webp";
        }
        return "image/jpeg";
    }

    /** 예외 관련 */
    private boolean isObjectNotFound(BmcException ex) {
        // 버킷 권한 오류도 404로 반환될 수 있으므로 객체 누락 코드까지 확인
        return ex.getStatusCode() == 404 && "ObjectNotFound".equals(ex.getServiceCode());
    }

    private ImageFailure storageUnavailable() {
        // 인증 정보가 포함될 수 있는 오류 원문은 사용자에게 노출하지 않음
        return new ImageFailure(HttpStatus.SERVICE_UNAVAILABLE, "OCI 이미지 저장소 연결 및 인증/IAM 설정을 확인하세요.");
    }


}
